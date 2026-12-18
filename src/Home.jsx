import React from "react";
import {
  Layers, Bot, Folder, BookOpen, PenLine, Moon, GitBranch, ScanLine,
  Settings2, Inbox, Stethoscope, Handshake, CalendarDays, Newspaper,
  Bookmark, MessageSquareText, HardDrive,
  Palette, Clipboard, FolderTree, PictureInPicture2, Languages,
} from "lucide-react";
import { HomeV16 } from "./HomeV16.jsx";

export const ICONS = {
  inbox: Inbox, assets: Layers, references: ScanLine, history: GitBranch,
  agents: Bot, projects: Folder, health: Stethoscope, collab: Handshake,
  calendar: CalendarDays, night: Moon, knowledge: BookOpen, notes: PenLine,
  aihot: Newspaper, learning: Bookmark, settings: Settings2,
  prompts: MessageSquareText, diskslim: HardDrive,
  // 待定的五个新工具（#181）
  inspiration: Palette, clipboard: Clipboard, organizer: FolderTree, overlay: PictureInPicture2, selection: Languages,
};

export function Home(props) {
  return <HomeV16 {...props} />;
}
