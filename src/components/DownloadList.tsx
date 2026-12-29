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
  Button,
  Divider,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Typography,
} from "@mui/material";
import { useState } from "react";
import type { Dict } from "../i18n";
import type { DownloadTask, ProgressStyle } from "../types";
import { CarbonLogo } from "./CarbonLogo";
import { DownloadRow } from "./DownloadRow";

interface DownloadListProps {
  tasks: DownloadTask[];
  progressStyle: ProgressStyle;
  selectedId: string | null;
  dict: Dict;
  onSelect: (id: string | null) => void;
  onOpenNew: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen: (id: string) => void;
  onReveal: (id: string) => void;
  onPopOut: (id: string) => void;
  onDelete: (id: string, deleteFile: boolean) => void;
}

interface MenuState {
  task: DownloadTask;
  mouseX: number;
  mouseY: number;
}

export function DownloadList({
  tasks,
  progressStyle,
  selectedId,
  dict,
  onSelect,
  onOpenNew,
  onPause,
  onResume,
  onRetry,
  onOpen,
  onReveal,
  onPopOut,
  onDelete,
}: DownloadListProps) {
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
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 1.5,
        }}
      >
        <Box sx={{ opacity: 0.22 }}>
          <CarbonLogo size={32} />
        </Box>
        <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
          {dict.noDownloads}
        </Typography>
        <Button
          variant="outlined"
          size="small"
          onClick={onOpenNew}
          startIcon={<AddRounded sx={{ fontSize: "16px !important" }} />}
          sx={{
            height: 30,
            px: 1.75,
            fontSize: 12,
            borderRadius: "7px",
            bgcolor: "background.paper",
            "& .MuiButton-startIcon": { mr: 0.5, ml: -0.25 },
          }}
        >
          {dict.newDownload}
        </Button>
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
        px: 1.5,
        py: 1,
      }}
    >
      <Stack spacing={0.6}>
        {tasks.map((task) => (
          <DownloadRow
            key={task.id}
            task={task}
            progressStyle={progressStyle}
            selected={selectedId === task.id}
            dict={dict}
            onSelect={() => onSelect(task.id)}
            onDoubleClick={() => {
              if (task.status === "completed") onOpen(task.id);
              else onPopOut(task.id);
            }}
            onContextMenu={(e) => handleContextMenu(task, e)}
            onPause={() => onPause(task.id)}
            onResume={() => onResume(task.id)}
            onRetry={() => onRetry(task.id)}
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

        {menu && menu.task.status !== "completed" && (
          <MenuItem
            onClick={() => {
              onPopOut(menu.task.id);
              closeMenu();
            }}
          >
            <ListItemIcon sx={{ minWidth: "24px !important" }}>
              <OpenInNewRounded sx={{ fontSize: 14 }} />
            </ListItemIcon>
            <ListItemText
              primary={dict.popOut}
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
