import { Code2, FileSearch, FileText, Globe, ImageIcon, MessageSquare, Presentation, Workflow, Zap } from "lucide-react";

/** Single source of truth for the agents offered in the UI (mirrors the server's list). */
export const AGENTS = [
  { id: "auto", label: "Auto", icon: Zap, hint: "Let Omnexa pick the best agent" },
  { id: "chat", label: "Chat", icon: MessageSquare, hint: "Conversation and explanations" },
  { id: "coding", label: "Coding", icon: Code2, hint: "Write, debug and build projects" },
  { id: "search", label: "Search", icon: Globe, hint: "Answers from the live web, with sources" },
  { id: "diagram", label: "Diagram", icon: Workflow, hint: "Flowcharts, sequence and ER diagrams" },
  { id: "rag", label: "PDF Q&A", icon: FileSearch, hint: "Ask questions about PDFs you upload, with page citations" },
  { id: "pdf", label: "PDF", icon: FileText, hint: "Generate a formatted PDF document" },
  { id: "ppt", label: "PPT", icon: Presentation, hint: "Generate a PowerPoint deck" },
  { id: "image", label: "Image", icon: ImageIcon, hint: "Generate an image" },
];

export const getAgent = (id) => AGENTS.find((agent) => agent.id === id);

/** Starter prompts shown on the empty state; each preselects its agent. */
export const SUGGESTIONS = [
  { agent: "search", title: "What's new in AI this week?", prompt: "What are the most important AI news stories this week?" },
  { agent: "diagram", title: "Diagram a login flow", prompt: "Draw a sequence diagram of an OAuth 2.0 login flow" },
  { agent: "coding", title: "Build a Pomodoro timer", prompt: "Build a Pomodoro timer web app with start, pause and reset" },
  { agent: "ppt", title: "Make a pitch deck", prompt: "Create a 6-slide pitch deck for a mobile app that helps people learn languages" },
];
