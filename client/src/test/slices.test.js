import { describe, expect, it } from "vitest";
import { createStore } from "../redux/store";
import {
  addConversation, patchConversation, removeConversation, setConversations, setSelectedConversation, touchConversation,
} from "../redux/conversationSlice";
import {
  addMessage, appendStreamText, endStream, failStream, removeTrailingAssistantMessages, setStreamStatus, startStream, updateMessage,
} from "../redux/messageSlice";
import { dismissToast, pushToast } from "../redux/uiSlice";
import { clearUser, setUser } from "../redux/userSlice";

describe("conversationSlice", () => {
  const seed = () => {
    const store = createStore();
    store.dispatch(setConversations([
      { _id: "a", title: "A", updatedAt: "2020-01-02T10:00:00Z" },
      { _id: "b", title: "B", updatedAt: "2020-01-01T10:00:00Z" },
    ]));
    return store;
  };

  it("pins a conversation to the top and mirrors changes on the selected one", () => {
    const store = seed();
    store.dispatch(setSelectedConversation(store.getState().conversation.conversations[1]));
    store.dispatch(patchConversation({ id: "b", pinned: true }));
    const { conversations, selectedConversation } = store.getState().conversation;
    expect(conversations.map((c) => c._id)).toEqual(["b", "a"]);
    expect(selectedConversation.pinned).toBe(true);
  });

  it("touching a conversation moves it above older ones", () => {
    const store = seed();
    store.dispatch(touchConversation("b"));
    expect(store.getState().conversation.conversations[0]._id).toBe("b");
  });

  it("removing the selected conversation clears the selection", () => {
    const store = seed();
    store.dispatch(addConversation({ _id: "c", title: "C", updatedAt: "2020-01-03T10:00:00Z" }));
    store.dispatch(setSelectedConversation({ _id: "c" }));
    store.dispatch(removeConversation("c"));
    expect(store.getState().conversation.selectedConversation).toBeNull();
    expect(store.getState().conversation.conversations).toHaveLength(2);
  });
});

describe("messageSlice streaming", () => {
  it("accumulates tokens, clears the status on the first token and resets on end", () => {
    const store = createStore();
    store.dispatch(startStream({ agent: "chat" }));
    store.dispatch(setStreamStatus("Searching the web…"));
    expect(store.getState().message.stream.status).toBe("Searching the web…");
    store.dispatch(appendStreamText("Hel"));
    store.dispatch(appendStreamText("lo"));
    expect(store.getState().message.stream).toMatchObject({ active: true, text: "Hello", status: null });
    store.dispatch(endStream());
    expect(store.getState().message.stream).toMatchObject({ active: false, text: "" });
  });

  it("keeps partial text when a stream fails", () => {
    const store = createStore();
    store.dispatch(startStream());
    store.dispatch(appendStreamText("partial"));
    store.dispatch(failStream("boom"));
    expect(store.getState().message.stream).toMatchObject({ active: false, text: "partial", error: "boom" });
  });

  it("removes trailing assistant replies for regenerate and updates by id", () => {
    const store = createStore();
    store.dispatch(addMessage({ _id: "1", role: "user", content: "q" }));
    store.dispatch(addMessage({ _id: "2", role: "assistant", content: "a" }));
    store.dispatch(updateMessage({ id: "2", changes: { feedback: "up" } }));
    expect(store.getState().message.messages[1].feedback).toBe("up");
    store.dispatch(removeTrailingAssistantMessages());
    expect(store.getState().message.messages.map((m) => m._id)).toEqual(["1"]);
  });
});

describe("uiSlice and userSlice", () => {
  it("caps toasts and dismisses by id", () => {
    const store = createStore();
    for (let i = 0; i < 6; i += 1) store.dispatch(pushToast({ message: `t${i}` }));
    const { toasts } = store.getState().ui;
    expect(toasts).toHaveLength(4);
    expect(toasts[0].message).toBe("t2");
    store.dispatch(dismissToast(toasts[0].id));
    expect(store.getState().ui.toasts).toHaveLength(3);
  });

  it("applies preference defaults and resets on sign-out", () => {
    const store = createStore();
    store.dispatch(setUser({ _id: "u", preferences: { defaultAgent: "coding" } }));
    expect(store.getState().user.preferences).toEqual({ customInstructions: "", defaultAgent: "coding", webContext: true });
    store.dispatch(clearUser());
    expect(store.getState().user).toMatchObject({ user: null, checked: true });
    expect(store.getState().user.preferences.defaultAgent).toBe("auto");
  });
});

describe("documentSlice", () => {
  it("tracks the PDFs of the open conversation and the one being indexed", async () => {
    const { addDocument, removeDocument, resetDocuments, setDocuments, setUploading } = await import("../redux/documentSlice");
    const store = createStore();
    store.dispatch(setDocuments({ documents: [{ id: "1", filename: "a.pdf", pages: 3 }], limits: { maxMb: 15, maxDocuments: 5 } }));
    store.dispatch(addDocument({ id: "2", filename: "b.pdf", pages: 1 }));
    store.dispatch(setUploading({ name: "c.pdf" }));
    expect(store.getState().document).toMatchObject({ uploading: { name: "c.pdf" }, limits: { maxMb: 15 } });
    store.dispatch(removeDocument("1"));
    expect(store.getState().document.items.map((d) => d.id)).toEqual(["2"]);
    store.dispatch(resetDocuments());
    expect(store.getState().document).toMatchObject({ items: [], uploading: null });
  });
});
