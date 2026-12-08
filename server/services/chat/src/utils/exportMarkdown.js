const ROLE_LABEL = { user: 'You', assistant: 'Omnexa AI' };

/** Renders a conversation as a portable Markdown transcript. */
export const conversationToMarkdown = (conversation, messages) => {
  const lines = [
    `# ${conversation.title}`,
    '',
    `_Exported from Omnexa AI on ${new Date().toISOString().slice(0, 10)}_`,
    '',
  ];

  for (const message of messages) {
    lines.push(`## ${ROLE_LABEL[message.role] ?? message.role}`, '', message.content.trim(), '');

    for (const attachment of message.attachments ?? [])
      lines.push(`- Attached file: \`${attachment.name}\``);
    for (const image of message.images ?? []) lines.push(`![Image](${image})`);
    for (const artifact of message.artifacts ?? []) {
      lines.push(
        artifact.url
          ? `- [${artifact.title || artifact.format}](${artifact.url})`
          : `- Generated project: ${artifact.title}`,
      );
    }
    if (message.sources?.length) {
      lines.push('', '**Sources**', '');
      message.sources.forEach((source, index) =>
        lines.push(`${index + 1}. [${source.title || source.url}](${source.url})`),
      );
    }
    lines.push('');
  }
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
};

/** A filesystem-safe file name derived from the conversation title. */
export const exportFileName = (title) =>
  `${
    (title || 'conversation')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'conversation'
  }.md`;
