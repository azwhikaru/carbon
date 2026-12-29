import DownloadRounded from "@mui/icons-material/DownloadRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import InsertDriveFileRounded from "@mui/icons-material/InsertDriveFileRounded";
import LinkRounded from "@mui/icons-material/LinkRounded";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  InputBase,
  Stack,
  Typography,
  useTheme,
} from "@mui/material";
import { useEffect, useRef, useState } from "react";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import { formatBytes, isHttpUrl } from "../lib/format";
import type { AddTaskRequest } from "../types";

interface NewTaskDialogProps {
  initialUrl?: string;
  initialFilename?: string;
  initialHeaders?: Record<string, string>;
  defaultDir: string;
  dict: Dict;
  onClose: () => void;
  onSubmit: (req: AddTaskRequest) => Promise<void>;
}

export function NewTaskDialog({
  initialUrl = "",
  initialFilename = "",
  initialHeaders,
  defaultDir,
  dict,
  onClose,
  onSubmit,
}: NewTaskDialogProps) {
  const theme = useTheme();
  const [url, setUrl] = useState(initialUrl);
  const [filename, setFilename] = useState(initialFilename);
  const [saveDir, setSaveDir] = useState(defaultDir);
  const [size, setSize] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const filenameEdited = useRef(Boolean(initialFilename));

  useEffect(() => {
    urlRef.current?.focus();
    if (!initialUrl) {
      navigator.clipboard
        .readText()
        .then((text) => {
          if (text && isHttpUrl(text)) {
            setUrl((prev) => prev || text.trim());
          }
        })
        .catch(() => {});
    }
  }, [initialUrl]);

  useEffect(() => {
    const trimmed = url.trim();
    if (!isHttpUrl(trimmed)) {
      setSize(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setProbing(true);
      setError(null);
      try {
        const res = await api.probeUrl(trimmed, initialHeaders);
        if (cancelled) return;
        setSize(res.totalSize);
        if (!filenameEdited.current && res.filename) {
          setFilename(res.filename);
        }
      } catch {
        if (!cancelled) setSize(null);
      } finally {
        if (!cancelled) setProbing(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [url, initialHeaders]);

  const handleBrowse = async () => {
    const picked = await api.pickFolder(saveDir);
    if (picked) setSaveDir(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!isHttpUrl(trimmed) || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        url: trimmed,
        filename: filename.trim() || undefined,
        saveDir: saveDir.trim() || undefined,
        headers: initialHeaders,
        autoStart: true,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  const valid = isHttpUrl(url);
  const fieldBg =
    theme.palette.mode === "dark"
      ? "rgba(255,255,255,0.07)"
      : "rgba(0,0,0,0.045)";

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={false} slotProps={{ paper: { sx: { maxWidth: 410 } } }}>
      <Box component="form" onSubmit={handleSubmit} sx={{ p: 2.25 }}>
        <Stack spacing={1.25}>
          {/* URL */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              height: 40,
              px: 1.5,
              gap: 1.25,
              borderRadius: "11px",
              bgcolor: fieldBg,
            }}
          >
            <LinkRounded sx={{ fontSize: 18, color: "text.secondary", flexShrink: 0 }} />
            <InputBase
              inputRef={urlRef}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              sx={{
                flex: 1,
                bgcolor: "transparent",
                fontSize: 13,
                "& input": { p: 0 },
              }}
            />
            {probing ? (
              <CircularProgress size={14} sx={{ color: "text.secondary" }} />
            ) : (
              size !== null && (
                <Typography
                  className="tabular"
                  sx={{
                    flexShrink: 0,
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: "text.secondary",
                  }}
                >
                  {formatBytes(size)}
                </Typography>
              )
            )}
          </Box>

          {/* Filename */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              height: 40,
              px: 1.5,
              gap: 1.25,
              borderRadius: "11px",
              bgcolor: fieldBg,
            }}
          >
            <InsertDriveFileRounded
              sx={{ fontSize: 17, color: "text.secondary", flexShrink: 0 }}
            />
            <InputBase
              value={filename}
              onChange={(e) => {
                filenameEdited.current = true;
                setFilename(e.target.value);
              }}
              sx={{
                flex: 1,
                bgcolor: "transparent",
                fontSize: 13,
                "& input": { p: 0 },
              }}
            />
          </Box>

          {/* Save directory */}
          <Box
            onClick={() => void handleBrowse()}
            sx={{
              display: "flex",
              alignItems: "center",
              height: 40,
              px: 1.5,
              gap: 1.25,
              borderRadius: "11px",
              bgcolor: fieldBg,
              cursor: "pointer",
              transition: "background-color 140ms ease",
              "&:hover": {
                bgcolor:
                  theme.palette.mode === "dark"
                    ? "rgba(255,255,255,0.1)"
                    : "rgba(0,0,0,0.07)",
              },
            }}
          >
            <FolderOpenRounded
              sx={{ fontSize: 17, color: "text.secondary", flexShrink: 0 }}
            />
            <Typography
              noWrap
              title={saveDir}
              sx={{ flex: 1, fontSize: 12.5, color: "text.secondary" }}
            >
              {saveDir}
            </Typography>
          </Box>

          {error && (
            <Typography sx={{ fontSize: 12, color: "error.main", px: 0.5 }}>
              {error}
            </Typography>
          )}

          <Box sx={{ display: "flex", justifyContent: "flex-end", pt: 0.5 }}>
            <Button
              type="submit"
              variant="contained"
              disabled={!valid || submitting}
              aria-label={dict.download}
              sx={{
                minWidth: 52,
                height: 36,
                borderRadius: "999px",
                px: 2.25,
                boxShadow: "none",
                "&:hover": { boxShadow: "none", filter: "brightness(1.06)" },
              }}
            >
              {submitting ? (
                <CircularProgress size={16} sx={{ color: "#FFFFFF" }} />
              ) : (
                <DownloadRounded sx={{ fontSize: 20 }} />
              )}
            </Button>
          </Box>
        </Stack>
      </Box>
    </Dialog>
  );
}
