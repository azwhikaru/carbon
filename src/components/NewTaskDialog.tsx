import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  IconButton,
  InputBase,
  Stack,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import { expandUrls } from "../lib/batch";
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
  const [url, setUrl] = useState(initialUrl);
  const [filename, setFilename] = useState(initialFilename);
  const [saveDir, setSaveDir] = useState(defaultDir);
  const [size, setSize] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const filenameEdited = useRef(Boolean(initialFilename));

  const expandedUrls = useMemo(() => expandUrls(url), [url]);
  const isBatch = expandedUrls.length > 1;
  const singleUrl = expandedUrls.length === 1 ? expandedUrls[0] : "";

  useEffect(() => {
    urlRef.current?.focus();
    if (!initialUrl) {
      navigator.clipboard
        .readText()
        .then((text) => {
          if (text && expandUrls(text).length > 0) {
            setUrl((prev) => prev || text.trim());
          }
        })
        .catch(() => {});
    }
  }, [initialUrl]);

  useEffect(() => {
    if (!singleUrl || !isHttpUrl(singleUrl)) {
      setSize(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setProbing(true);
      setError(null);
      try {
        const res = await api.probeUrl(singleUrl, initialHeaders);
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
  }, [singleUrl, initialHeaders]);

  const handleBrowse = async () => {
    const picked = await api.pickFolder(saveDir);
    if (picked) setSaveDir(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expandedUrls.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (isBatch) {
        for (const u of expandedUrls) {
          await onSubmit({
            url: u,
            saveDir: saveDir.trim() || undefined,
            headers: initialHeaders,
            autoStart: true,
          });
        }
      } else {
        await onSubmit({
          url: singleUrl,
          filename: filename.trim() || undefined,
          saveDir: saveDir.trim() || undefined,
          headers: initialHeaders,
          autoStart: true,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  const valid = expandedUrls.length > 0;

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth={false}
      slotProps={{ paper: { sx: { maxWidth: 440 } } }}
    >
      <Box component="form" onSubmit={handleSubmit} sx={{ p: 2.25 }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            mb: 1.75,
          }}
        >
          <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>
            {dict.newDownload}
          </Typography>
          {isBatch ? (
            <Typography
              className="tabular"
              sx={{ fontSize: 12, fontWeight: 600, color: "primary.main" }}
            >
              {expandedUrls.length}
            </Typography>
          ) : probing ? (
            <CircularProgress size={13} sx={{ color: "text.secondary" }} />
          ) : (
            size !== null && (
              <Typography
                className="tabular"
                sx={{ fontSize: 12, color: "text.secondary" }}
              >
                {formatBytes(size)}
              </Typography>
            )
          )}
        </Box>

        <Stack spacing={1.25}>
          <FieldRow label={dict.url}>
            <InputBase
              inputRef={urlRef}
              multiline
              minRows={1}
              maxRows={5}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && valid) {
                  e.preventDefault();
                  void handleSubmit(e as unknown as React.FormEvent);
                }
              }}
              placeholder="https://"
              sx={{
                width: "100%",
                minHeight: 34,
                py: 0.75,
                px: 1.25,
                borderRadius: "7px",
                border: "1px solid",
                borderColor: "divider",
                bgcolor: "background.default",
              }}
            />
          </FieldRow>

          {!isBatch && (
            <FieldRow label={dict.filename}>
              <InputBase
                value={filename}
                onChange={(e) => {
                  filenameEdited.current = true;
                  setFilename(e.target.value);
                }}
                sx={{
                  width: "100%",
                  height: 34,
                  px: 1.25,
                  borderRadius: "7px",
                  border: "1px solid",
                  borderColor: "divider",
                  bgcolor: "background.default",
                }}
              />
            </FieldRow>
          )}

          <FieldRow label={dict.saveTo}>
            <Box sx={{ display: "flex", gap: 0.75, width: "100%" }}>
              <InputBase
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                sx={{
                  flex: 1,
                  minWidth: 0,
                  height: 34,
                  px: 1.25,
                  borderRadius: "7px",
                  border: "1px solid",
                  borderColor: "divider",
                  bgcolor: "background.default",
                  fontSize: 12,
                }}
              />
              <IconButton
                aria-label={dict.browse}
                onClick={() => void handleBrowse()}
                sx={{
                  width: 34,
                  height: 34,
                  borderRadius: "7px",
                  border: "1px solid",
                  borderColor: "divider",
                  color: "text.secondary",
                }}
              >
                <FolderOpenRounded sx={{ fontSize: 16 }} />
              </IconButton>
            </Box>
          </FieldRow>

          {error && (
            <Typography sx={{ fontSize: 12, color: "error.main" }}>
              {error}
            </Typography>
          )}
        </Stack>

        <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 2.25 }}>
          <Button
            variant="outlined"
            size="small"
            onClick={onClose}
            sx={{ height: 32, px: 1.75, fontSize: 12.5 }}
          >
            {dict.cancel}
          </Button>
          <Button
            type="submit"
            variant="contained"
            size="small"
            disabled={!valid || submitting}
            sx={{ height: 32, px: 2, fontSize: 12.5 }}
          >
            {submitting ? (
              <CircularProgress size={14} sx={{ color: "#FFFFFF" }} />
            ) : (
              dict.startDownload
            )}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}

function FieldRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
      <Typography
        sx={{ fontSize: 11.5, fontWeight: 500, color: "text.secondary" }}
      >
        {label}
      </Typography>
      {children}
    </Box>
  );
}
