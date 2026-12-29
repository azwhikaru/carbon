import { createTheme, styled, Switch, type Theme } from "@mui/material";

export function createCarbonTheme(mode: "light" | "dark"): Theme {
  const isDark = mode === "dark";

  // Calm Apple/Linear two-surface palette: soft muted sidebar + pure main canvas
  const bgDefault = isDark ? "#111113" : "#FFFFFF";
  const bgPaper = isDark ? "#19191C" : "#F5F5F7";
  const textPrimary = isDark ? "#F2F2F4" : "#18181B";
  const textSecondary = isDark ? "#8E8E93" : "#71717A";
  const primary = isDark ? "#0A84FF" : "#007AFF";
  const success = isDark ? "#30D158" : "#22C55E";
  const error = isDark ? "#FF453A" : "#EF4444";
  const divider = isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.065)";

  return createTheme({
    palette: {
      mode,
      primary: {
        main: primary,
        contrastText: "#FFFFFF",
      },
      success: {
        main: success,
      },
      error: {
        main: error,
      },
      background: {
        default: bgDefault,
        paper: bgPaper,
      },
      text: {
        primary: textPrimary,
        secondary: textSecondary,
      },
      divider,
      action: {
        hover: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.035)",
        selected: isDark ? "rgba(10,132,255,0.14)" : "rgba(0,122,255,0.075)",
      },
    },
    typography: {
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
      fontSize: 13,
      button: {
        textTransform: "none",
        fontWeight: 500,
      },
    },
    shape: {
      borderRadius: 7,
    },
    components: {
      MuiButtonBase: {
        defaultProps: {
          disableRipple: true,
        },
        styleOverrides: {
          root: {
            outline: "none",
            "&:focus, &:focus-visible": {
              outline: "none",
            },
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            borderRadius: 7,
            boxShadow: "none",
            minHeight: 28,
            transition:
              "background-color 120ms ease, border-color 120ms ease, filter 120ms ease",
            "&:hover": {
              boxShadow: "none",
            },
          },
          containedPrimary: {
            "&:hover": {
              filter: "brightness(1.06)",
            },
          },
          outlined: {
            borderColor: divider,
            color: textPrimary,
            "&:hover": {
              borderColor: isDark
                ? "rgba(255,255,255,0.18)"
                : "rgba(0,0,0,0.16)",
              backgroundColor: isDark
                ? "rgba(255,255,255,0.04)"
                : "rgba(0,0,0,0.025)",
            },
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            borderRadius: 6,
            transition: "background-color 120ms ease, color 120ms ease",
          },
        },
      },
      MuiTooltip: {
        defaultProps: {
          enterDelay: 380,
          arrow: false,
        },
        styleOverrides: {
          tooltip: {
            fontSize: 11,
            fontWeight: 500,
            padding: "4px 8px",
            borderRadius: 6,
            backgroundColor: isDark
              ? "rgba(38,38,42,0.96)"
              : "rgba(24,24,27,0.92)",
            color: "#FFFFFF",
            backdropFilter: "blur(12px)",
            boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 12,
            backgroundImage: "none",
            backgroundColor: bgDefault,
            border: `1px solid ${divider}`,
            boxShadow: isDark
              ? "0 20px 56px rgba(0,0,0,0.6), 0 2px 8px rgba(0,0,0,0.35)"
              : "0 20px 56px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.06)",
          },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: {
            "&:not(.MuiBackdrop-invisible)": {
              backgroundColor: isDark ? "rgba(0,0,0,0.48)" : "rgba(0,0,0,0.16)",
              backdropFilter: "blur(4px)",
            },
            "&.MuiBackdrop-invisible": {
              backgroundColor: "transparent",
              backdropFilter: "none",
            },
          },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: {
            borderRadius: 10,
            backgroundImage: "none",
            backgroundColor: isDark
              ? "rgba(34,34,38,0.95)"
              : "rgba(255,255,255,0.95)",
            backdropFilter: "blur(18px)",
            border: `1px solid ${divider}`,
            boxShadow: isDark
              ? "0 12px 32px rgba(0,0,0,0.52)"
              : "0 12px 32px rgba(0,0,0,0.11)",
            padding: 4,
            outline: "none",
          },
          list: {
            padding: 0,
            outline: "none",
            "&:focus, &:focus-visible": {
              outline: "none",
            },
          },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            borderRadius: 6,
            minHeight: 28,
            padding: "4px 10px",
            fontSize: 12.5,
            gap: 8,
            outline: "none",
            "&:focus, &:focus-visible": {
              outline: "none",
            },
            "&.Mui-focusVisible": {
              backgroundColor: isDark
                ? "rgba(255,255,255,0.08)"
                : "rgba(0,0,0,0.05)",
            },
          },
        },
      },
      MuiInputBase: {
        styleOverrides: {
          root: {
            backgroundColor: "transparent",
            borderRadius: 7,
            fontSize: 12.5,
          },
        },
      },
    },
  });
}

export const AppleSwitch = styled(Switch)(({ theme }) => {
  const isDark = theme.palette.mode === "dark";
  return {
    width: 34,
    height: 19,
    padding: 0,
    "& .MuiSwitch-switchBase": {
      padding: 0,
      margin: 2,
      transitionDuration: "150ms",
      "&.Mui-checked": {
        transform: "translateX(15px)",
        color: "#fff",
        "& + .MuiSwitch-track": {
          backgroundColor: theme.palette.success.main,
          opacity: 1,
          border: 0,
        },
      },
    },
    "& .MuiSwitch-thumb": {
      boxSizing: "border-box",
      width: 15,
      height: 15,
      backgroundColor: "#FFFFFF",
      boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
    },
    "& .MuiSwitch-track": {
      borderRadius: 10,
      backgroundColor: isDark
        ? "rgba(255,255,255,0.16)"
        : "rgba(113,113,122,0.24)",
      opacity: 1,
      transition: theme.transitions.create(["background-color"], {
        duration: 150,
      }),
    },
  };
});

export function subtleTrackBg(theme: Theme): string {
  return theme.palette.mode === "dark"
    ? "rgba(255,255,255,0.07)"
    : "rgba(0,0,0,0.045)";
}
