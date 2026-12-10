export type Attachment = {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  size: number;
};

export type Source = {
  title: string;
  uri: string;
  snippet?: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  apiText?: string;
  quote?: string;
  attachments?: Attachment[];
  sources?: Source[];
  videos?: Source[];
  suggestions?: string[];
  loading?: boolean;
  error?: string;
};

export type Thread = {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
};
