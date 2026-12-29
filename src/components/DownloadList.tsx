import AddRounded from "@mui/icons-material/AddRounded";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import {
  Box,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  useTheme,
} from "@mui/material";
import { useState } from "react";
import type { Dict } from "../i18n";
import type { DownloadTask } from "../types";
import { DownloadRow } from "./DownloadRow";

interface DownloadListProps {
  tasks: DownloadTask[];
  selectedId: string | null;
  dict: Dict;
  onSelect: (id: string | null) => void;
  onOpenNew: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen: (id: string) => void;
  onReveal: (id: string) => void;
  onDelete: (id: string, deleteFile: boolean) => void;
}

interface MenuState {
  task: DownloadTask;
  mouseX: number;
  mouseY: number;
}

export function DownloadList({
  tasks,
  selectedId,
  dict,
  onSelect,
  onOpenNew,
  onPause,
  onResume,
  onRetry,
  onOpen,
  onReveal,
  onDelete,
}: DownloadListProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const [menu, setMenu] = useState<MenuState | null>(null);

  const handleContextMenu = (task: DownloadTask, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(task.id);
    setMenu({
      task,
      mouseX: e.clientX + 2,
      mouseY: e.clientY - 4,
    });
  };

  const closeMenu = () => setMenu(null);

  if (tasks.length === 0) {
    return (
      <Box
        sx={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <IconButton
          aria-label={dict.newTask}
          onClick={onOpenNew}
          sx={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            bgcolor: "background.paper",
            color: "primary.main",
            border: "1px solid",
            borderColor: "divider",
            boxShadow: isDark
              ? "0 8px 28px rgba(0,0,0,0.4)"
              : "0 8px 28px rgba(0,0,0,0.08)",
            transition: "transform 160ms ease, box-shadow 160ms ease",
            "&:hover": {
              bgcolor: "background.paper",
              transform: "translateY(-1px) scale(1.04)",
              boxShadow: isDark
                ? "0 12px 32px rgba(0,0,0,0.5)"
                : "0 12px 32px rgba(0,122,255,0.14)",
            },
          }}
        >
          <AddRounded sx={{ fontSize: 28 }} />
        </IconButton>
      </Box>
    );
  }

  return (
    <Box
      role="listbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
      sx={{
        flex: 1,
        overflowY: "auto",
        px: 2,
        py: 1.5,
      }}
    >
      <Stack spacing={0.85}>
        {tasks.map((task) => (
          <DownloadRow
            key={task.id}
            task={task}
            selected={selectedId === task.id}
            dict={dict}
            onSelect={() => onSelect(task.id)}
            onContextMenu={(e) => handleContextMenu(task, e)}
            onPause={() => onPause(task.id)}
            onResume={() => onResume(task.id)}
            onRetry={() => onRetry(task.id)}
            onOpen={() => onOpen(task.id)}
            onReveal={() => onReveal(task.id)}
            onRemove={() => onDelete(task.id, false)}
          />
        ))}
      </Stack>

      <Menu
        open={menu !== null}
        onClose={closeMenu}
        anchorReference="anchorPosition"
        anchorPosition={
          menu ? { top: menu.mouseY, left: menu.mouseX } : undefined
        }
      >
        {menu?.task.status === "completed" && (
          <MenuItem
            onClick={() => {
              onOpen(menu.task.id);
              closeMenu();
            }}
          >
            <ListItemIcon sx={{ minWidth: "24px !important" }}>
              <OpenInNewRounded sx={{ fontSize: 15 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.open}
              slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
            />
          </MenuItem>
        )}

        {menu?.task.status === "completed" && (
          <MenuItem
            onClick={() => {
              onReveal(menu.task.id);
              closeMenu();
            }}
          >
            <ListItemIcon sx={{ minWidth: "24px !important" }}>
              <FolderOpenRounded sx={{ fontSize: 15 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.showInFolder}
              slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
            />
          </MenuItem>
        )}

        {(menu?.task.status === "downloading" ||
          menu?.task.status === "queued") && (
          <MenuItem
            onClick={() => {
              onPause(menu.task.id);
              closeMenu();
            }}
          >
            <ListItemIcon sx={{ minWidth: "24px !important" }}>
              <PauseRounded sx={{ fontSize: 16 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.pause}
              slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
            />
          </MenuItem>
        )}

        {menu?.task.status === "paused" && (
          <MenuItem
            onClick={() => {
              onResume(menu.task.id);
              closeMenu();
            }}
          >
            <ListItemIcon sx={{ minWidth: "24px !important" }}>
              <PlayArrowRounded sx={{ fontSize: 16 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.resume}
              slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
            />
          </MenuItem>
        )}

        {menu?.task.status === "error" && (
          <MenuItem
            onClick={() => {
              onRetry(menu.task.id);
              closeMenu();
            }}
          >
            <ListItemIcon sx={{ minWidth: "24px !important" }}>
              <RefreshRounded sx={{ fontSize: 15 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.retry}
              slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
            />
          </MenuItem>
        )}

        <MenuItem
          onClick={() => {
            if (menu) void navigator.clipboard.writeText(menu.task.url);
            closeMenu();
          }}
        >
          <ListItemIcon sx={{ minWidth: "24px !important" }}>
            <ContentCopyRounded sx={{ fontSize: 14 }} />
          </ListItemIcon>
          <ListItemText
            primary={dict.copyLink}
            slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
          />
        </MenuItem>

        <Divider sx={{ my: "4px !important" }} />

        <MenuItem
          onClick={() => {
            if (menu) onDelete(menu.task.id, false);
            closeMenu();
          }}
        >
          <ListItemIcon sx={{ minWidth: "24px !important" }}>
            <DeleteOutlineRounded sx={{ fontSize: 15 }} />
          </ListItemIcon>
          <ListItemText
            primary={dict.remove}
            slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
          />
        </MenuItem>

        {menu?.task.status === "completed" && (
          <MenuItem
            onClick={() => {
              onDelete(menu.task.id, true);
              closeMenu();
            }}
            sx={{ color: "error.main" }}
          >
            <ListItemIcon
              sx={{ minWidth: "24px !important", color: "error.main" }}
            >
              <DeleteOutlineRounded sx={{ fontSize: 15 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.deleteFile}
              slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
            />
          </MenuItem>
        )}
      </Menu>
    </Box>
  );
}
