import { createTheme, styled, Switch, type Theme } from "@mui/material";

export function createCarbonTheme(mode: "light" | "dark"): Theme {
  const isDark = mode === "dark";

  const bgDefault = isDark ? "#1C1C1E" : "#F5F5F7";
  const bgPaper = isDark ? "#2C2C2E" : "#FFFFFF";
  const textPrimary = isDark ? "#F5F5F7" : "#1D1D1F";
  const textSecondary = isDark ? "#98989D" : "#86868B";
  const primary = isDark ? "#0A84FF" : "#007AFF";
  const success = isDark ? "#30D158" : "#34C759";
  const error = isDark ? "#FF453A" : "#FF3B30";
  const divider = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const subtleFill = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.045)";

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
        hover: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)",
        selected: isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.06)",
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
      borderRadius: 12,
    },
    components: {
      MuiButtonBase: {
        defaultProps: {
          disableRipple: true,
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            borderRadius: 9,
            transition: "background-color 140ms ease, color 140ms ease, transform 100ms ease",
            "&:active": {
              transform: "scale(0.94)",
            },
          },
        },
      },
      MuiTooltip: {
        defaultProps: {
          enterDelay: 350,
          arrow: false,
        },
        styleOverrides: {
          tooltip: {
            fontSize: 11,
            fontWeight: 500,
            padding: "4px 8px",
            borderRadius: 7,
            backgroundColor: isDark ? "rgba(44,44,46,0.94)" : "rgba(29,29,31,0.9)",
            color: "#FFFFFF",
            backdropFilter: "blur(12px)",
            boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 18,
            backgroundImage: "none",
            border: `1px solid ${divider}`,
            boxShadow: isDark
              ? "0 24px 60px rgba(0,0,0,0.6), 0 2px 10px rgba(0,0,0,0.35)"
              : "0 24px 60px rgba(0,0,0,0.14), 0 2px 10px rgba(0,0,0,0.06)",
          },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: {
            backgroundColor: isDark ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.18)",
            backdropFilter: "blur(6px)",
          },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: {
            borderRadius: 12,
            backgroundImage: "none",
            backgroundColor: isDark ? "rgba(44,44,46,0.92)" : "rgba(255,255,255,0.92)",
            backdropFilter: "blur(20px)",
            border: `1px solid ${divider}`,
            boxShadow: isDark
              ? "0 12px 32px rgba(0,0,0,0.5)"
              : "0 12px 32px rgba(0,0,0,0.12)",
            padding: 4,
          },
          list: {
            padding: 0,
          },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            minHeight: 30,
            padding: "4px 10px",
            fontSize: 12.5,
            gap: 8,
          },
        },
      },
      MuiInputBase: {
        styleOverrides: {
          root: {
            backgroundColor: subtleFill,
            borderRadius: 10,
            fontSize: 13,
            transition: "box-shadow 140ms ease, background-color 140ms ease",
          },
        },
      },
    },
  });
}

export const AppleSwitch = styled(Switch)(({ theme }) => {
  const isDark = theme.palette.mode === "dark";
  return {
    width: 38,
    height: 22,
    padding: 0,
    "& .MuiSwitch-switchBase": {
      padding: 0,
      margin: 2,
      transitionDuration: "180ms",
      "&.Mui-checked": {
        transform: "translateX(16px)",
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
      width: 18,
      height: 18,
      backgroundColor: "#FFFFFF",
      boxShadow: "0 1px 3px rgba(0,0,0,0.22)",
    },
    "& .MuiSwitch-track": {
      borderRadius: 11,
      backgroundColor: isDark ? "rgba(255,255,255,0.16)" : "rgba(120,120,128,0.2)",
      opacity: 1,
      transition: theme.transitions.create(["background-color"], {
        duration: 180,
      }),
    },
  };
});

export function subtleTrackBg(theme: Theme): string {
  return theme.palette.mode === "dark"
    ? "rgba(255,255,255,0.08)"
    : "rgba(0,0,0,0.055)";
}
