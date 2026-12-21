import {
  Bot,
  Waypoints,
  MessageCircleMore,
  MessagesSquare,
  PanelsTopLeft,
  ArrowUpRight,
} from "lucide-react";
import { Link } from "react-router";
import {
  builderHome,
  logicHome,
  managerHome,
  chatbotHome,
  threadsHome,
} from "@/lib/aip-paths";

export function AipLinks() {
  return (
    <nav
      aria-label="AIP applications"
      className="flex flex-wrap items-center gap-2"
    >
      {[
        { path: builderHome, label: "Agent Builder", Icon: Bot },
        { path: managerHome, label: "Agent Manager", Icon: PanelsTopLeft },
        { path: logicHome, label: "AIP Logic", Icon: Waypoints },
        { path: threadsHome, label: "AIP Threads", Icon: MessageCircleMore },
        { path: chatbotHome, label: "Chatbot Studio", Icon: MessagesSquare },
      ].map(({ path, label, Icon }) => (
        <Link
          key={path}
          to={path}
          className="flex items-center gap-2 rounded border bg-card px-3 py-1.5 text-[13px] font-medium shadow-xs hover:bg-accent"
        >
          <Icon size={15} className="text-[#7961db]" />
          {label}
          <ArrowUpRight size={13} className="text-muted-foreground" />
        </Link>
      ))}
    </nav>
  );
}
