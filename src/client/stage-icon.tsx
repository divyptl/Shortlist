import { Bookmark, Send, ClipboardList, MessagesSquare, FileCheck, CircleCheck, CircleX, Clock, Undo2 } from "lucide-react";
import type { ApplicationData } from "../contracts/types";
const icons = { Saved: Bookmark, Applied: Send, "Online Assessment": ClipboardList, Interviewing: MessagesSquare,
 Offer: FileCheck, Accepted: CircleCheck, Rejected: CircleX, Ghosted: Clock, Withdrawn: Undo2 };
export function StageIcon({stage}:{stage:ApplicationData["stage"]}) {
  const Icon = icons[stage];
  return <Icon size={16} aria-hidden="true" />;
}
