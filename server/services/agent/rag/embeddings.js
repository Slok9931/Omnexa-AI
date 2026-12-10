import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';

/**
 * Gemini embeddings tuned for retrieval.
 *
 * Gemini produces better vectors when it knows the role of the text, so
 * documents are embedded as RETRIEVAL_DOCUMENT and questions as
 * RETRIEVAL_QUERY. LangChain fixes one task type per instance, so this small
 * adapter keeps two instances behind the single Embeddings interface the
 * vector store expects.
 */
export const createGeminiEmbeddings = ({ apiKey, model = 'gemini-embedding-001' }) => {
  const common = { apiKey, model, outputDimensionality: 3072, maxRetries: 5, maxConcurrency: 2 };
  const documents = new GoogleGenerativeAIEmbeddings({ ...common, taskType: 'RETRIEVAL_DOCUMENT' });
  const queries = new GoogleGenerativeAIEmbeddings({ ...common, taskType: 'RETRIEVAL_QUERY' });

  return {
    embedDocuments: (texts) => documents.embedDocuments(texts),
    embedQuery: (text) => queries.embedQuery(text),
  };
};
