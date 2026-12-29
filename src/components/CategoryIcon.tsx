import AppsRounded from "@mui/icons-material/AppsRounded";
import CodeRounded from "@mui/icons-material/CodeRounded";
import DescriptionRounded from "@mui/icons-material/DescriptionRounded";
import ImageRounded from "@mui/icons-material/ImageRounded";
import InsertDriveFileRounded from "@mui/icons-material/InsertDriveFileRounded";
import Inventory2Rounded from "@mui/icons-material/Inventory2Rounded";
import MovieRounded from "@mui/icons-material/MovieRounded";
import MusicNoteRounded from "@mui/icons-material/MusicNoteRounded";
import { Box, useTheme } from "@mui/material";
import { getFileCategory, type FileCategory } from "../lib/format";

const CATEGORY_STYLE: Record<
  FileCategory,
  { color: string; bgLight: string; bgDark: string }
> = {
  video: {
    color: "#AF52DE",
    bgLight: "rgba(175,82,222,0.1)",
    bgDark: "rgba(191,90,242,0.18)",
  },
  audio: {
    color: "#FF2D55",
    bgLight: "rgba(255,45,85,0.1)",
    bgDark: "rgba(255,55,95,0.18)",
  },
  image: {
    color: "#FF9500",
    bgLight: "rgba(255,149,0,0.11)",
    bgDark: "rgba(255,159,10,0.18)",
  },
  archive: {
    color: "#5856D6",
    bgLight: "rgba(88,86,214,0.1)",
    bgDark: "rgba(94,92,230,0.18)",
  },
  doc: {
    color: "#007AFF",
    bgLight: "rgba(0,122,255,0.1)",
    bgDark: "rgba(10,132,255,0.18)",
  },
  app: {
    color: "#34C759",
    bgLight: "rgba(52,199,89,0.11)",
    bgDark: "rgba(48,209,88,0.18)",
  },
  code: {
    color: "#32ADE6",
    bgLight: "rgba(50,173,230,0.11)",
    bgDark: "rgba(100,210,255,0.18)",
  },
  file: {
    color: "#6E6E73",
    bgLight: "rgba(110,110,115,0.1)",
    bgDark: "rgba(152,152,157,0.16)",
  },
};

function Glyph({ category, size }: { category: FileCategory; size: number }) {
  const sx = { fontSize: size };
  switch (category) {
    case "video":
      return <MovieRounded sx={sx} />;
    case "audio":
      return <MusicNoteRounded sx={sx} />;
    case "image":
      return <ImageRounded sx={sx} />;
    case "archive":
      return <Inventory2Rounded sx={sx} />;
    case "doc":
      return <DescriptionRounded sx={sx} />;
    case "app":
      return <AppsRounded sx={sx} />;
    case "code":
      return <CodeRounded sx={sx} />;
    default:
      return <InsertDriveFileRounded sx={sx} />;
  }
}

export function CategoryBadge({
  filename,
  mime,
  size = 34,
  error = false,
}: {
  filename: string;
  mime?: string | null;
  size?: number;
  error?: boolean;
}) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const category = getFileCategory(filename, mime);
  const st = CATEGORY_STYLE[category];
  const glyphSize = Math.round(size * 0.54);

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: `${Math.round(size * 0.24)}px`,
        bgcolor: error
          ? isDark
            ? "rgba(255,69,58,0.16)"
            : "rgba(255,59,48,0.1)"
          : isDark
            ? st.bgDark
            : st.bgLight,
        color: error ? "error.main" : st.color,
      }}
    >
      <Glyph category={category} size={glyphSize} />
    </Box>
  );
}
