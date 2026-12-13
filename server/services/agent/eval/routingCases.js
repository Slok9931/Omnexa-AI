/**
 * Labelled prompts for the routing check on the developer page.
 * `expected` is the ordered list of agents a sensible router should pick.
 * `hasDocuments` pretends the conversation already has an uploaded PDF.
 *
 * Add cases that went wrong in real use. A few of these depend on how you
 * would label them yourself; if a failure looks fair, fix the label.
 */
export const ROUTING_CASES = [
  // Plain conversation
  { prompt: 'Explain how a database index speeds up a query', expected: ['chat'] },
  { prompt: 'Hi! How are you today?', expected: ['chat'] },
  { prompt: 'What is the difference between TCP and UDP?', expected: ['chat'] },
  { prompt: 'Write a short poem about autumn rain', expected: ['chat'] },
  { prompt: 'Give me three tips for a job interview', expected: ['chat'] },

  // Needs the live web
  { prompt: 'What are the biggest AI stories this week?', expected: ['search'] },
  { prompt: 'What is the current price of Bitcoin?', expected: ['search'] },
  { prompt: 'Who won the latest Formula 1 race?', expected: ['search'] },
  {
    prompt: 'What is the newest stable version of Node.js and what changed?',
    expected: ['search'],
  },

  // Code
  { prompt: 'Build a Pomodoro timer web app with start, pause and reset', expected: ['coding'] },
  { prompt: 'Write a Python function that merges two sorted lists', expected: ['coding'] },
  { prompt: 'Create a React todo app that saves tasks in local storage', expected: ['coding'] },
  {
    prompt: 'Why does my JavaScript for loop never stop? for (let i = 0; i >= 0; i++) {}',
    expected: ['coding'],
  },

  // Diagrams
  { prompt: 'Draw a sequence diagram of an OAuth 2.0 login', expected: ['diagram'] },
  { prompt: 'Create a flowchart for a user signup process', expected: ['diagram'] },
  {
    prompt: 'Make an ER diagram for a library with books, members and loans',
    expected: ['diagram'],
  },

  // Documents
  { prompt: 'Make a PDF study guide on the French Revolution', expected: ['pdf'] },
  { prompt: 'Generate a PDF report about solar energy', expected: ['pdf'] },
  { prompt: 'Create a one-page PDF cheat sheet for Git commands', expected: ['pdf'] },
  { prompt: 'Make a 6-slide pitch deck for a language-learning app', expected: ['ppt'] },
  { prompt: 'Create a PowerPoint presentation about climate change', expected: ['ppt'] },
  { prompt: 'Build a slide deck introducing our new coffee brand', expected: ['ppt'] },

  // Images
  {
    prompt: 'Generate an image of a neon city skyline at dusk, synthwave style',
    expected: ['image'],
  },
  { prompt: 'Create a picture of a cat astronaut floating in space', expected: ['image'] },

  // Questions about an uploaded PDF
  {
    prompt: 'What does the termination clause in my contract say?',
    expected: ['rag'],
    hasDocuments: true,
  },
  {
    prompt: 'Summarise the uploaded PDF in five bullet points',
    expected: ['rag'],
    hasDocuments: true,
  },
  {
    prompt: 'According to the document, how did revenue change compared with last year?',
    expected: ['rag'],
    hasDocuments: true,
  },

  // Several agents on one request
  {
    prompt: 'Draw a diagram of how DNS works and then make a PDF about it',
    expected: ['diagram', 'pdf'],
  },
  {
    prompt: 'Build a simple calculator app and then make slides explaining how it works',
    expected: ['coding', 'ppt'],
  },
];
