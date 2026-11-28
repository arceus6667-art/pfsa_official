export type CommunityChannel = {
  id: string;
  title: string;
  programme: string | null;
  unread: number;
};
export type CommunityMessage = {
  id: number;
  client_id: string;
  channel_id: string;
  sender_id: string;
  sender_name: string;
  sender_is_admin: boolean;
  body: string;
  reply_to: number | null;
  created_at: string;
  removed: boolean;
  answered: boolean;
};
export type CommunityRestriction = {
  mode: "muted" | "blocked";
  reason: string;
  expires_at: string | null;
};
export type CommunityOverview = {
  channels: CommunityChannel[];
  restriction: CommunityRestriction | null;
  open_reports: number;
  disclosure: string;
};
export type CommunityReport = {
  id: number;
  message_id: number;
  reporter_id: string;
  reporter_name: string | null;
  reason: string;
  status: string;
  resolution: string | null;
  channel_id: string;
  sender_id: string;
  sender_name: string;
  message_body: string;
  created_at: string;
};
export type CommunityMember = {
  user_id: string;
  name: string;
  email: string;
  programme: string;
  mode: "none" | "muted" | "blocked";
  expires_at: string | null;
};
export function mergeMessages(
  previous: CommunityMessage[],
  incoming: CommunityMessage[],
  maximum = 300,
) {
  const map = new Map(previous.map((m) => [m.id, m]));
  for (const message of incoming) map.set(message.id, message);
  return Array.from(map.values())
    .sort((a, b) => a.id - b.id)
    .slice(-maximum);
}
export function validCommunityText(body: string) {
  return (
    body.trim().length > 0 &&
    body.length <= 4000 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)
  );
}
