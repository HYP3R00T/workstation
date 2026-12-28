// The icon of a file, by its kind.
import {
  FileCodeIcon,
  FileHeadphoneIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  ImageIcon,
} from "lucide-react";
import { type FileKind, kindOf } from "@/lib/file-kinds.ts";

const ICONS: Record<FileKind, typeof FileIcon> = {
  html: FileCodeIcon,
  image: ImageIcon,
  markdown: FileTextIcon,
  code: FileCodeIcon,
  text: FileTextIcon,
  table: FileSpreadsheetIcon,
  pdf: FileTextIcon,
  audio: FileHeadphoneIcon,
  video: FileVideoIcon,
};

export function FileTypeIcon({
  path,
  className,
}: {
  path: string;
  className?: string;
}) {
  const kind = kindOf(path);
  const Icon = kind === undefined ? FileIcon : ICONS[kind];
  return <Icon className={className} />;
}
