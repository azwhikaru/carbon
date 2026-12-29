import AddRounded from "@mui/icons-material/AddRounded";
import BarChartRounded from "@mui/icons-material/BarChartRounded";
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
  selectedIds: Set<string>;
  dict: Dict;
  onRowClick: (taskId: string, e: React.MouseEvent) => void;
  onToggleCheck: (taskId: string) => void;
  onClearSelection: () => void;
  onSelectSingle: (taskId: string) => void;
  onOpenNew: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen: (id: string) => void;
  onReveal: (id: string) => void;
  onPopOut: (id: string) => void;
  onDelete: (id: string, deleteFile: boolean) => void;
  onBatchPause: (ids: string[]) => void;
  onBatchResume: (ids: string[]) => void;
  onBatchDelete: (ids: string[], deleteFile: boolean) => void;
}

interface MenuAnchor {
  task: DownloadTask;
  mouseX: number;
  mouseY: number;
  isBatch: boolean;
  batchIds: string[];
}

export function DownloadList({
  tasks,
  progressStyle,
  selectedIds,
  dict,
  onRowClick,
  onToggleCheck,
  onClearSelection,
  onSelectSingle,
  onOpenNew,
  onPause,
  onResume,
  onRetry,
  onOpen,
  onReveal,
  onPopOut,
  onDelete,
  onBatchPause,
  onBatchResume,
  onBatchDelete,
}: DownloadListProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);

  const selectionActive = selectedIds.size > 0;

  const handleContextMenu = (task: DownloadTask, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const isPartOfMulti = selectedIds.has(task.id) && selectedIds.size > 1;
    if (!isPartOfMulti) {
      onSelectSingle(task.id);
    }
    setMenuAnchor({
      task,
      mouseX: e.clientX + 2,
      mouseY: e.clientY - 4,
      isBatch: isPartOfMulti,
      batchIds: isPartOfMulti ? Array.from(selectedIds) : [task.id],
    });
    setMenuOpen(true);
  };

  const closeMenu = () => setMenuOpen(false);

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
        <Box sx={{ opacity: 0.2 }}>
          <CarbonLogo size={30} />
        </Box>
        <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
          {dict.noDownloads}
        </Typography>
        <Button
          variant="outlined"
          size="small"
          onClick={onOpenNew}
          startIcon={<AddRounded sx={{ fontSize: "15px !important" }} />}
          sx={{
            height: 29,
            px: 1.5,
            fontSize: 12,
            borderRadius: "7px",
            "& .MuiButton-startIcon": { mr: 0.4, ml: -0.2 },
          }}
        >
          {dict.newDownload}
        </Button>
      </Box>
    );
  }

  const batchCount = menuAnchor?.batchIds.length ?? 0;
  const batchHasCompleted =
    menuAnchor?.isBatch &&
    tasks.some(
      (t) => menuAnchor.batchIds.includes(t.id) && t.status === "completed"
    );

  return (
    <Box
      role="listbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClearSelection();
      }}
      sx={{
        flex: 1,
        overflowY: "auto",
      }}
    >
      {tasks.map((task) => (
        <DownloadRow
          key={task.id}
          task={task}
          progressStyle={progressStyle}
          selected={selectedIds.has(task.id)}
          selectionActive={selectionActive}
          dict={dict}
          onRowClick={(e) => onRowClick(task.id, e)}
          onToggleCheck={() => onToggleCheck(task.id)}
          onDoubleClick={() => {
            if (task.status === "completed" && !task.fileMissing) onOpen(task.id);
            else onPopOut(task.id);
          }}
          onContextMenu={(e) => handleContextMenu(task, e)}
          onPause={() => onPause(task.id)}
          onResume={() => onResume(task.id)}
          onRetry={() => onRetry(task.id)}
          onReveal={() => onReveal(task.id)}
          onPopOut={() => onPopOut(task.id)}
          onRemove={() => onDelete(task.id, false)}
        />
      ))}

      <Menu
        open={menuOpen && menuAnchor !== null}
        onClose={closeMenu}
        autoFocus={false}
        anchorReference="anchorPosition"
        anchorPosition={
          menuAnchor
            ? { top: menuAnchor.mouseY, left: menuAnchor.mouseX }
            : undefined
        }
        transitionDuration={{ enter: 95, exit: 70 }}
        slotProps={{
          backdrop: { invisible: true },
          transition: {
            onExited: () => setMenuAnchor(null),
          },
        }}
      >
        {menuAnchor?.isBatch
          ? [
              <MenuItem
                key="bpause"
                onClick={() => {
                  onBatchPause(menuAnchor.batchIds);
                  closeMenu();
                }}
              >
                <ListItemIcon sx={{ minWidth: "24px !important" }}>
                  <PauseRounded sx={{ fontSize: 16 }} />
                </ListItemIcon>
                <ListItemText
                  primary={`${dict.pause} (${batchCount})`}
                  slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
                />
              </MenuItem>,
              <MenuItem
                key="bresume"
                onClick={() => {
                  onBatchResume(menuAnchor.batchIds);
                  closeMenu();
                }}
              >
                <ListItemIcon sx={{ minWidth: "24px !important" }}>
                  <PlayArrowRounded sx={{ fontSize: 16 }} />
                </ListItemIcon>
                <ListItemText
                  primary={`${dict.resume} (${batchCount})`}
                  slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
                />
              </MenuItem>,
              <Divider key="bdiv" sx={{ my: "4px !important" }} />,
              <MenuItem
                key="bdel"
                onClick={() => {
                  onBatchDelete(menuAnchor.batchIds, false);
                  closeMenu();
                }}
              >
                <ListItemIcon sx={{ minWidth: "24px !important" }}>
                  <DeleteOutlineRounded sx={{ fontSize: 15 }} />
                </ListItemIcon>
                <ListItemText
                  primary={`${dict.remove} (${batchCount})`}
                  slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
                />
              </MenuItem>,
              ...(batchHasCompleted
                ? [
                    <MenuItem
                      key="bdel-file"
                      onClick={() => {
                        onBatchDelete(menuAnchor.batchIds, true);
                        closeMenu();
                      }}
                      sx={{ color: "error.main" }}
                    >
                      <ListItemIcon
                        sx={{
                          minWidth: "24px !important",
                          color: "error.main",
                        }}
                      >
                        <DeleteOutlineRounded sx={{ fontSize: 15 }} />
                      </ListItemIcon>
                      <ListItemText
                        primary={`${dict.deleteFile} (${batchCount})`}
                        slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
                      />
                    </MenuItem>,
                  ]
                : []),
            ]
          : menuAnchor
            ? [
                menuAnchor.task.status === "completed" && (
                  <MenuItem
                    key="open"
                    disabled={Boolean(menuAnchor.task.fileMissing)}
                    onClick={() => {
                      onOpen(menuAnchor.task.id);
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
                ),
                menuAnchor.task.status === "completed" && (
                  <MenuItem
                    key="reveal"
                    disabled={Boolean(menuAnchor.task.fileMissing)}
                    onClick={() => {
                      onReveal(menuAnchor.task.id);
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
                ),
                menuAnchor.task.status === "completed" && (
                  <MenuItem
                    key="stats"
                    onClick={() => {
                      onPopOut(menuAnchor.task.id);
                      closeMenu();
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: "24px !important" }}>
                      <BarChartRounded sx={{ fontSize: 15 }} />
                    </ListItemIcon>
                    <ListItemText
                      primary={dict.details}
                      slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
                    />
                  </MenuItem>
                ),
                (menuAnchor.task.status === "downloading" ||
                  menuAnchor.task.status === "queued") && (
                  <MenuItem
                    key="pause"
                    onClick={() => {
                      onPause(menuAnchor.task.id);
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
                ),
                menuAnchor.task.status === "paused" && (
                  <MenuItem
                    key="resume"
                    onClick={() => {
                      onResume(menuAnchor.task.id);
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
                ),
                menuAnchor.task.status === "error" && (
                  <MenuItem
                    key="retry"
                    onClick={() => {
                      onRetry(menuAnchor.task.id);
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
                ),
                menuAnchor.task.status !== "completed" && (
                  <MenuItem
                    key="popout"
                    onClick={() => {
                      onPopOut(menuAnchor.task.id);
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
                ),
                <MenuItem
                  key="copy"
                  onClick={() => {
                    void navigator.clipboard.writeText(menuAnchor.task.url);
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
                </MenuItem>,
                <Divider key="div" sx={{ my: "4px !important" }} />,
                <MenuItem
                  key="remove"
                  onClick={() => {
                    onDelete(menuAnchor.task.id, false);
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
                </MenuItem>,
                menuAnchor.task.status === "completed" && (
                  <MenuItem
                    key="delfile"
                    disabled={Boolean(menuAnchor.task.fileMissing)}
                    onClick={() => {
                      onDelete(menuAnchor.task.id, true);
                      closeMenu();
                    }}
                    sx={{ color: "error.main" }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: "24px !important",
                        color: "error.main",
                      }}
                    >
                      <DeleteOutlineRounded sx={{ fontSize: 15 }} />
                    </ListItemIcon>
                    <ListItemText
                      primary={dict.deleteFile}
                      slotProps={{ primary: { sx: { fontSize: 12.5 } } }}
                    />
                  </MenuItem>
                ),
              ].filter(Boolean)
            : null}
      </Menu>
    </Box>
  );
}
