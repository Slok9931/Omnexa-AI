const DAY = 24 * 60 * 60 * 1000;

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const bucketFor = (updatedAt, now) => {
  const age = (startOfDay(now) - startOfDay(new Date(updatedAt))) / DAY;
  if (age <= 0) return "Today";
  if (age === 1) return "Yesterday";
  if (age <= 7) return "Previous 7 days";
  if (age <= 30) return "Previous 30 days";
  return "Older";
};

const ORDER = ["Pinned", "Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Older"];

/** Groups a (pre-sorted) conversation list into labelled sidebar sections. */
export const groupConversations = (conversations, now = new Date()) => {
  const groups = new Map();
  for (const conversation of conversations) {
    const label = conversation.pinned ? "Pinned" : bucketFor(conversation.updatedAt, now);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(conversation);
  }
  return ORDER.filter((label) => groups.has(label)).map((label) => ({ label, items: groups.get(label) }));
};

/** Pinned first, then most recently active. Mirrors the server's ordering. */
export const sortConversations = (conversations) =>
  [...conversations].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.updatedAt) - new Date(a.updatedAt),
  );
