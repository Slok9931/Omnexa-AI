import { AppError, badRequest, tooManyRequests } from '../../../shared/errors.js';
import { getModel, selectUserLlm } from '../config/llmModels.js';
import { classifyProviderError } from '../utils/providerErrors.js';
import { FAILURE_REPLY } from '../utils/failure.js';
import { composePrompt } from '../utils/prompt.js';
import { contentToText, truncate } from '../utils/text.js';
import { buildTurnRecord, classifyOutcome } from '../utils/telemetry.js';
import { createCollector, runWithUsage } from '../utils/usage.js';

// Enough that the memory step can fold older turns into a summary instead of losing them.
const HISTORY_FETCH_LIMIT = 80;
const FALLBACK_TITLE_CHARS = 40;
const VERBATIM_DOCUMENT_REQUEST =
  /\b(?:verbatim|word[- ]for[- ]word|exact(?:ly)? the same text|same text without (?:losing|omitting|changing)|without (?:losing|omitting|leaving out|changing) (?:anything|the text|a word)|preserve (?:the )?(?:exact|full|entire|original) text)\b/i;

/**
 * One conversation turn, split in two so the HTTP layer can still answer with
 * a normal JSON error (404, 400) before it commits to a streaming response:
 *
 *   prepare()  - ownership check, load history, persist the user message
 *   execute()  - run the agent graph, persist the assistant message
 */
export const createTurnService = ({
  graph,
  chatClient,
  authClient,
  documents,
  usage,
  telemetry,
  judge,
  logger,
}) => {
  const loadUserLlm = async (userId, mode) => {
    if (!authClient.getLlmSettings) return null;
    let settings;
    try {
      settings = await authClient.getLlmSettings(userId);
    } catch (error) {
      logger?.warn({ err: error }, 'could not load the user model settings');
      throw new AppError(503, 'Could not load your model settings. Please try again.', {
        code: 'LLM_SETTINGS_UNAVAILABLE',
        cause: error,
      });
    }
    return selectUserLlm(settings, mode);
  };

  const prepare = async ({ userId, body }) => {
    // Cost control: refuse before anything is saved, so a blocked message leaves no trace.
    const allowance = usage ? await usage.check(userId) : { limited: false };
    if (allowance.limited) {
      throw tooManyRequests(
        `You have used today's allowance of ${allowance.budget.toLocaleString('en-US')} tokens. It resets at midnight UTC.`,
        { code: 'DAILY_BUDGET_REACHED', details: allowance },
      );
    }
    const { conversationId, regenerate, agent, attachments = [] } = body;

    // Fetching first doubles as the ownership check (404 for foreign ids).
    const stored = await chatClient.getMessages(userId, conversationId, {
      limit: HISTORY_FETCH_LIMIT,
      includeAttachmentContent: true,
    });

    // The user's own model for this turn, if they chose one for this agent. Resolved
    // before anything is saved or deleted, so a missing key fails the turn cleanly.
    const llm = await loadUserLlm(userId, agent ?? 'auto');

    let history = stored;
    let prompt = body.prompt?.trim();
    let turnAttachments = attachments;

    if (regenerate) {
      const lastUserIndex = stored.findLastIndex((message) => message.role === 'user');
      if (lastUserIndex === -1) throw badRequest('There is no message to regenerate');
      // Drop every reply after the last user message, then answer it again.
      for (const reply of stored.slice(lastUserIndex + 1)) {
        await chatClient.deleteMessage(userId, conversationId, reply._id);
      }
      history = stored.slice(0, lastUserIndex);
      prompt = stored[lastUserIndex].content;
      turnAttachments = stored[lastUserIndex].attachments ?? [];
    } else {
      await chatClient.saveMessage(userId, {
        conversationId,
        role: 'user',
        content: prompt,
        attachments: turnAttachments.map(({ name, content }) => ({
          name,
          size: content.length,
          content,
        })),
      });
    }

    const preferences = await authClient.getPreferences(userId);
    // Documents are optional: if the vector store hiccups, a normal chat must still work.
    const hasDocuments = await Promise.resolve(documents?.count({ userId, conversationId }))
      .then((count) => count > 0)
      .catch((error) => {
        logger?.warn({ err: error }, 'could not check for uploaded documents');
        return false;
      });
    return {
      userId,
      conversationId,
      agent,
      prompt,
      attachments: turnAttachments,
      history,
      verbatimSource: VERBATIM_DOCUMENT_REQUEST.test(prompt)
        ? ([...history].reverse().find((message) => message.role === 'assistant')?.content ?? null)
        : null,
      hasDocuments,
      regenerate: Boolean(regenerate),
      isFirstTurn: stored.length === 0 && !regenerate,
      instructions: preferences.customInstructions ?? '',
      webContext: preferences.webContext !== false,
      llm,
    };
  };

  const execute = async (turn, { emit = () => {}, signal } = {}) => {
    let result;
    const collector = createCollector();
    const startedAt = Date.now();
    let firstTokenAt = null;
    let plannedAgents = null;
    // Time to first token, for the developer page. Everything else passes through untouched.
    const timedEmit = (event, data) => {
      if (event === 'token' && firstTokenAt === null) firstTokenAt = Date.now();
      if (event === 'meta') plannedAgents = data.agents ?? [data.agent];
      emit(event, data);
    };
    const note = ({ from = result, answer = '', aborted = false, error = false }) =>
      telemetry?.recordTurn(
        buildTurnRecord({
          turn,
          result: from,
          collector,
          status: classifyOutcome({
            result: from,
            answer,
            aborted,
            error,
            failureReply: FAILURE_REPLY,
          }),
          startedAt,
          firstTokenAt,
          plannedAgents,
          endedAt: Date.now(),
        }),
      );
    try {
      result = await runWithUsage(collector, () =>
        graph.invoke(
          {
            rawPrompt: turn.prompt,
            prompt: composePrompt(turn.prompt, turn.attachments),
            attachments: turn.attachments,
            messages: turn.history,
            verbatimSource: turn.verbatimSource,
            conversationId: turn.conversationId,
            userId: turn.userId,
            hasDocuments: turn.hasDocuments,
            instructions: turn.instructions,
            webContext: turn.webContext,
            agent: turn.agent,
          },
          // The signal is passed via `configurable` only. Handing it to LangGraph
          // itself would abort the whole run and discard the partial answer;
          // nodes observe it and return what they have so far instead.
          {
            configurable: { emit: timedEmit, signal, documents, logger, llm: turn.llm },
            recursionLimit: 60,
          },
        ),
      );
    } catch (error) {
      // A stopped or failed turn still spent tokens.
      await usage?.record(turn.userId, { agent: turn.agent, ...collector });
      await note({ aborted: Boolean(signal?.aborted), error: !signal?.aborted });
      if (signal?.aborted) return { aborted: true };
      // A bad key / no quota / unknown model on the user's own account gets a clear, actionable message.
      // Planning and conversation context run on the lead model; an agent's own failures were explained already.
      throw classifyProviderError(error, turn.llm?.lead) ?? error;
    }
    await usage?.record(turn.userId, { agent: result?.agent, ...collector, turn: true });

    const answer = result?.aiResponse ?? '';
    if (signal?.aborted && !answer.trim()) {
      await note({ aborted: true });
      return { aborted: true };
    }
    // An agent that finished without saying anything still owes the user a reply.
    if (!answer.trim()) {
      logger?.warn(
        { agent: result?.agent, conversationId: turn.conversationId },
        'agent produced no answer; sending the fallback reply',
      );
    }

    const message = await chatClient.saveMessage(turn.userId, {
      conversationId: turn.conversationId,
      role: 'assistant',
      content: answer.trim() ? answer : FAILURE_REPLY,
      images: result.images ?? [],
      artifacts: result.artifacts ?? [],
      sources: result.sources ?? [],
      agent: result.agent,
    });

    await note({ answer, aborted: Boolean(signal?.aborted) });
    gradeInBackground({ turn, result, answer });
    return { aborted: Boolean(signal?.aborted), message, agent: result.agent };
  };

  /**
   * Hands a share of good answers to the judge. It runs after the reply has
   * been sent, never delays the user, and a failure only costs a data point.
   */
  const gradeInBackground = ({ turn, result, answer }) => {
    if (!judge?.shouldJudge() || !answer.trim() || answer === FAILURE_REPLY || result?.halted)
      return;
    const agents = result?.plan?.map((step) => step.agent) ?? [result?.agent];
    // Only a single rag or search answer has evidence that belongs to it.
    const evidence =
      agents.length === 1 && ['rag', 'search'].includes(agents[0]) ? result.evidence : '';
    judge
      .judge({ id: turn.conversationId, agents, question: turn.prompt, answer, evidence })
      .catch((error) => logger?.warn({ err: error }, 'grading failed'));
  };

  /** A short title for the first exchange. Never throws: a title is cosmetic. */
  const generateTitle = async (turn) => {
    const { userId, conversationId, prompt } = turn;
    let title = truncate(prompt.replace(/\s+/g, ' ').trim(), FALLBACK_TITLE_CHARS);
    try {
      const llm = await getModel('title', { configurable: { llm: turn.llm } });
      const collector = createCollector();
      const response = await runWithUsage(collector, () =>
        llm.invoke(
          `Write a title of at most 5 words for a conversation that starts with the message below. ` +
            `Reply with the title only: no quotes, no trailing punctuation, same language as the message.\n\n` +
            `Message: ${truncate(prompt, 600)}`,
        ),
      );
      await usage?.record(userId, { agent: 'chat', ...collector });
      const generated = contentToText(response.content)
        .split('\n')[0]
        .replace(/^["'“”\s]+|["'“”.\s]+$/g, '');
      if (generated && generated.length <= 80) title = generated;
    } catch (error) {
      logger?.warn({ err: error }, 'title generation failed, using fallback');
    }
    await chatClient.renameConversation(userId, conversationId, title);
    return title;
  };

  return { prepare, execute, generateTitle };
};
