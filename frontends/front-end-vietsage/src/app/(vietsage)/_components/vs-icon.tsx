import type { CSSProperties, ReactNode } from "react";

type VsIconProps = {
  name: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
};

function iconGlyph(name: string): ReactNode {
  switch (name) {
    case "videocam":
    case "camera":
      return (
        <>
          <path d="M15 10l4.553-2.276A1 1 0 0 1 21 8.618v6.764a1 1 0 0 1-1.447.894L15 14v-4z" />
          <rect width="14" height="12" x="1" y="6" rx="2" ry="2" />
        </>
      );

    case "menu":
    case "reorder":
      return (
        <>
          <path d="M3 6h18" />
          <path d="M3 12h18" />
          <path d="M3 18h18" />
        </>
      );

    case "arrow_back":
      return (
        <>
          <path d="M19 12H5" />
          <path d="m12 19-7-7 7-7" />
        </>
      );

    case "arrow_forward":
      return (
        <>
          <path d="M5 12h14" />
          <path d="m12 5 7 7-7 7" />
        </>
      );

    case "arrow_upward":
    case "arrow_up":
      return (
        <>
          <path d="M12 19V5" />
          <path d="m5 12 7-7 7 7" />
        </>
      );

    case "arrow_downward":
    case "arrow_down":
      return (
        <>
          <path d="M12 5v14" />
          <path d="m19 12-7 7-7-7" />
        </>
      );

    case "unfold_more":
    case "swap_vert":
    case "sort":
      return (
        <>
          <path d="m7 15 5 5 5-5" />
          <path d="m7 9 5-5 5 5" />
        </>
      );

    case "north_east":
    case "arrow_outward":
      return (
        <>
          <path d="M7 17L17 7" />
          <path d="M7 7h10v10" />
        </>
      );

    case "swap_horiz":
    case "sync_alt":
      return (
        <>
          <path d="M7 16h13m0 0-4 4m4-4-4-4" />
          <path d="M17 8H4m0 0 4-4M4 8l4 4" />
        </>
      );

    case "hub":
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <circle cx="19" cy="5" r="2" />
          <circle cx="5" cy="5" r="2" />
          <circle cx="19" cy="19" r="2" />
          <circle cx="5" cy="19" r="2" />
          <path d="M12 9V7" />
          <path d="m14 13.5 3.5 3.5" />
          <path d="m10 13.5-3.5 3.5" />
          <path d="m14 10.5 3.5-3.5" />
          <path d="m10 10.5-3.5-3.5" />
        </>
      );

    case "storefront":
    case "store":
      return (
        <>
          <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
          <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
          <path d="M2 7h20" />
          <path d="M22 7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2" />
        </>
      );

    case "link_off":
      return (
        <>
          <path d="m2 2 20 20" />
          <path d="M10 5a5 5 0 0 1 7.07 7.07" />
          <path d="M14 19a5 5 0 0 1-7.07-7.07" />
        </>
      );

    case "home":
      return (
        <>
          <path d="m3 10 9-7 9 7" />
          <path d="M5 10v10h14V10" />
          <path d="M9 20v-6h6v6" />
        </>
      );

    case "search":
      return (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 5 5" />
        </>
      );

    case "add":
    case "plus":
      return (
        <>
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </>
      );

    case "content_copy":
    case "copy":
      return (
        <>
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </>
      );

    case "star":
      return (
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      );

    case "add_circle":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8" />
          <path d="M8 12h8" />
        </>
      );

    case "filter_list":
      return (
        <>
          <path d="M4 7h16" />
          <path d="M7 12h10" />
          <path d="M10 17h4" />
        </>
      );

    case "visibility":
      return (
        <>
          <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      );

    case "visibility_off":
      return (
        <>
          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
          <path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
          <path d="M2 2l20 20" />
        </>
      );

    case "history":
      return (
        <>
          <path d="M4 7v5h5" />
          <path d="M4.8 12a7.2 7.2 0 1 0 2.1-5.1L4 9.8" />
          <path d="M12 8v4l3 2" />
        </>
      );

    case "restart_alt":
    case "refresh":
      return (
        <>
          <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.8 1.04 6.44 2.73" />
          <path d="M21 3v5h-5" />
        </>
      );

    case "notifications":
      return (
        <>
          <path d="M6 8a6 6 0 1 1 12 0c0 4.5 1.4 6 2.7 7.3a1 1 0 0 1-.7 1.7H4a1 1 0 0 1-.7-1.7C4.6 14 6 12.5 6 8Z" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </>
      );

    case "volume_up":
      return (
        <>
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </>
      );

    case "volume_off":
      return (
        <>
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <line x1="22" x2="16" y1="9" y2="15" />
          <line x1="16" x2="22" y1="9" y2="15" />
        </>
      );

    case "priority_high":
      return (
        <>
          <path d="M12 4v10" />
          <circle cx="12" cy="19" r="1.2" fill="currentColor" stroke="none" />
        </>
      );

    case "event":
    case "calendar":
    case "calendar_today":
      return (
        <>
          <path d="M7 3v4" />
          <path d="M17 3v4" />
          <rect x="4" y="5" width="16" height="16" rx="2" />
          <path d="M4 10h16" />
        </>
      );

    case "flight_land":
    case "flight":
      return (
        <>
          <path d="M2 22h20" />
          <path d="M19 13.5 14 12l-5 4-2-1 3-5-3.5-1L4 10l-2-1 3.5-2L17 11.5l3.5 1a1.5 1.5 0 0 1-.5 2.5z" />
        </>
      );

    case "print":
    case "printer":
      return (
        <>
          <path d="M6 9V2h12v7" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" rx="1" />
        </>
      );

    case "book_online":
      return (
        <>
          <rect x="5" y="2" width="14" height="20" rx="2" />
          <path d="M9 7h6" />
          <path d="M9 11h6" />
          <path d="M10 15h4" />
        </>
      );

    case "chevron_left":
      return <path d="m15 18-6-6 6-6" />;

    case "chevron_right":
      return <path d="m9 18 6-6-6-6" />;

    case "expand_more":
    case "chevron_down":
    case "keyboard_arrow_down":
      return <path d="m6 9 6 6 6-6" />;

    case "expand_less":
    case "chevron_up":
    case "keyboard_arrow_up":
      return <path d="m18 15-6-6-6 6" />;

    case "location_on":
    case "place":
      return (
        <>
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
          <circle cx="12" cy="10" r="3" />
        </>
      );

    case "my_location":
    case "crosshair":
      return (
        <>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <line x1="12" y1="2" x2="12" y2="5" />
          <line x1="12" y1="19" x2="12" y2="22" />
          <line x1="2" y1="12" x2="5" y2="12" />
          <line x1="19" y1="12" x2="22" y2="12" />
        </>
      );

    case "map":
      return (
        <>
          <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
          <line x1="9" y1="3" x2="9" y2="18" />
          <line x1="15" y1="6" x2="15" y2="21" />
        </>
      );

    case "landscape":
    case "terrain":
    case "mountains":
      return (
        <>
          <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
        </>
      );

    case "waves":
      return (
        <>
          <path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
          <path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
          <path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
        </>
      );

    case "forest":
    case "park":
      return (
        <>
          <path d="M12 2 7 9h3l-4 7h6v4h2v-4h6l-4-7h3L12 2z" />
        </>
      );

    case "check":
      return <path d="M20 6 9 17l-5-5" />;

    case "bookmark":
      return <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />;

    case "tune":
      return (
        <>
          <path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6" />
        </>
      );

    case "filter_alt_off":
      return (
        <>
          <path d="m2 2 20 20" />
          <path d="M4.5 4.5l5.5 6.5V17l4 2v-4.5l2-2.5" />
          <path d="M7 4h13l-4.5 5.5" />
        </>
      );

    case "log_in":
    case "login":
      return (
        <>
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
          <polyline points="10 17 15 12 10 7" />
          <line x1="15" y1="12" x2="3" y2="12" />
        </>
      );

    case "log_out":
    case "logout":
      return (
        <>
          <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" />
          <path d="M14 16l4-4-4-4" />
          <path d="M18 12H9" />
        </>
      );

    case "person":
    case "account_circle":
      return (
        <>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </>
      );

    case "dashboard":
    case "space_dashboard":
      return (
        <>
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="13" y="3" width="8" height="5" rx="1.5" />
          <rect x="13" y="10" width="8" height="11" rx="1.5" />
          <rect x="3" y="13" width="8" height="8" rx="1.5" />
        </>
      );

    case "qr_code":
      return (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <path d="M15 15h2v2h-2z" />
          <path d="M19 15h2v2h-2z" />
          <path d="M15 19h6" />
        </>
      );

    case "qr_code_scanner":
      return (
        <>
          <path d="M5 4H3v5" />
          <path d="M19 4h2v5" />
          <path d="M5 20H3v-5" />
          <path d="M19 20h2v-5" />
          <rect x="7" y="6" width="4" height="4" rx="0.8" />
          <rect x="14" y="6" width="3" height="3" rx="0.7" />
          <rect x="7" y="13" width="3" height="3" rx="0.7" />
          <path d="M14 13h2v2h-2z" />
          <path d="M17 16h-3" />
        </>
      );

    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5" />
          <path d="M12 8h.01" />
        </>
      );

    case "groups":
    case "group":
      return (
        <>
          <circle cx="9" cy="9" r="2.5" />
          <circle cx="16" cy="8" r="2" />
          <path d="M4 19a5 5 0 0 1 10 0" />
          <path d="M13 19a4 4 0 0 1 7 0" />
        </>
      );

    case "shield":
    case "security":
      return <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />;

    case "lock":
      return (
        <>
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </>
      );

    case "lock_open":
      return (
        <>
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 9.9-1" />
        </>
      );

    case "workspace_premium":
    case "military_tech":
    case "medal":
      return (
        <>
          <circle cx="12" cy="8" r="6" />
          <path d="m15.5 13.5 2.5 8.5-6-3.5-6 3.5 2.5-8.5" />
        </>
      );

    case "grid_view":
    case "view_module":
      return (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </>
      );

    case "calendar_view_week":
    case "view_timeline":
    case "table_chart":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M3 9h18" />
          <path d="M9 9v11" />
          <path d="M15 9v11" />
        </>
      );

    case "view_list":
    case "list":
      return (
        <>
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" />
          <line x1="3" y1="12" x2="3.01" y2="12" />
          <line x1="3" y1="18" x2="3.01" y2="18" />
        </>
      );

    case "settings":
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 0 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1Z" />
        </>
      );

    case "concierge":
    case "room_service":
      return (
        <>
          <path d="M4 13h16" />
          <path d="M7 13a5 5 0 1 1 10 0" />
          <path d="M12 8V6" />
          <path d="M3 17h18" />
          <path d="M6 21h12" />
        </>
      );

    case "badge":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="11" r="2.5" />
          <path d="M14 10h4" />
          <path d="M14 14h3" />
        </>
      );

    case "assignment":
      return (
        <>
          <rect x="5" y="4" width="14" height="16" rx="2" />
          <path d="M9 9h6" />
          <path d="M9 13h6" />
          <path d="M9 17h4" />
        </>
      );

    case "payments":
      return (
        <>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
          <path d="M6 15h4" />
        </>
      );

    case "trending_up":
      return (
        <>
          <path d="M3 17 9 11l4 4 8-8" />
          <path d="M15 7h6v6" />
        </>
      );

    case "person_pin":
      return (
        <>
          <path d="M12 22s7-6 7-12a7 7 0 1 0-14 0c0 6 7 12 7 12Z" />
          <circle cx="12" cy="10" r="2.7" />
        </>
      );

    case "door_front":
      return (
        <>
          <path d="M6 3h10a1 1 0 0 1 1 1v17H5V4a1 1 0 0 1 1-1Z" />
          <path d="M10.5 12h.01" />
        </>
      );

    case "hotel":
      return (
        <>
          <path d="M4 12h16" />
          <path d="M6 12V8a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v4" />
          <path d="M14 12V9a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v3" />
          <path d="M5 12v8" />
          <path d="M19 12v8" />
        </>
      );

    case "more_vert":
      return (
        <>
          <circle cx="12" cy="6" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="12" cy="18" r="1.6" />
        </>
      );

    case "bed":
      return (
        <>
          <path d="M3 12h18" />
          <path d="M5 12V9a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3" />
          <path d="M14 12V10a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v2" />
          <path d="M4 12v6" />
          <path d="M20 12v6" />
        </>
      );

    case "verified":
    case "task_alt":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12.5 2.4 2.4 4.6-4.8" />
        </>
      );

    case "check":
      return <path d="m5 12 4 4 10-10" />;

    case "cleaning_services":
      return (
        <>
          <path d="m4 20 7-7" />
          <path d="M10 7 6 3l4-1 5 5" />
          <path d="m11 13 3 3" />
          <path d="m13 11 7-7" />
        </>
      );

    case "inventory_2":
      return (
        <>
          <path d="M3 8l9-5 9 5-9 5-9-5Z" />
          <path d="M3 8v8l9 5 9-5V8" />
          <path d="M12 13v8" />
        </>
      );

    case "water_drop":
      return <path d="M12 3c3.6 4 6 7.1 6 10a6 6 0 1 1-12 0c0-2.9 2.4-6 6-10Z" />;

    case "phone_in_talk":
      return (
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.8 19.8 0 0 1 3.09 5.18 2 2 0 0 1 5.08 3h3a2 2 0 0 1 2 1.72c.13.8.32 1.58.57 2.3a2 2 0 0 1-.45 2.11L9.1 10.2a16 16 0 0 0 4.7 4.7l1.07-1.1a2 2 0 0 1 2.11-.45c.72.25 1.5.44 2.3.57a2 2 0 0 1 1.72 2Z" />
      );

    case "build":
      return (
        <>
          <path d="M15 4a4 4 0 0 0 4.8 4.8L10.5 18 6 13.5l9.2-9.3A4 4 0 0 0 15 4Z" />
          <path d="m5 19 1.5-1.5" />
        </>
      );

    case "more_horiz":
      return (
        <>
          <circle cx="6" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="18" cy="12" r="1.6" />
        </>
      );

    case "restaurant":
      return (
        <>
          <path d="M6 3v8" />
          <path d="M9 3v8" />
          <path d="M6 7h3" />
          <path d="M7.5 11v10" />
          <path d="M16 3c2 1.5 2 5.5 0 7v11" />
        </>
      );

    case "local_laundry_service":
      return (
        <path d="M20.4 3.5 16 2a4 4 0 0 1-8 0L3.6 3.5a2 2 0 0 0-1.3 2.2l.6 3.5a1 1 0 0 0 1 .8H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.1a1 1 0 0 0 1-.8l.6-3.5a2 2 0 0 0-1.3-2.2Z" />
      );

    case "chat":
    case "chat_bubble":
      return (
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      );

    case "sparkle":
      return (
        <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3z" />
      );

    case "sparkles":
    case "auto_awesome":
      return (
        <>
          <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
          <path d="M20 3v4" />
          <path d="M22 5h-4" />
          <path d="M4 17v2" />
          <path d="M5 18H3" />
        </>
      );

    case "question_answer":
      return (
        <>
          <path d="M4 5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
          <path d="M18 9h2a2 2 0 0 1 2 2v7l-3-2h-1" />
        </>
      );

    case "support_agent":
      return (
        <>
          <path d="M4 13a8 8 0 1 1 16 0" />
          <path d="M4 13v4a2 2 0 0 0 2 2h1v-6H6a2 2 0 0 0-2 2Z" />
          <path d="M20 13v4a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2Z" />
          <path d="M10 20h4" />
        </>
      );

    case "meeting_room":
      return (
        <>
          <path d="M5 3h10a1 1 0 0 1 1 1v16H5z" />
          <path d="M9 12h.01" />
          <path d="M16 7h3v10h-3" />
        </>
      );

    case "edit_note":
      return (
        <>
          <path d="M4 4h12a2 2 0 0 1 2 2v4" />
          <path d="M4 8h8" />
          <path d="M4 12h6" />
          <path d="M4 20h8" />
          <path d="m13 18 5-5 2 2-5 5-3 1z" />
        </>
      );

    case "edit":
      return (
        <>
          <path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16z" />
          <path d="m13.5 6.5 4 4" />
        </>
      );

    case "delete":
      return (
        <>
          <path d="M4 7h16" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
          <path d="M6 7l1 14h10l1-14" />
          <path d="M9 7V4h6v3" />
        </>
      );

    case "block":
      return (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="m7.5 7.5 9 9" />
        </>
      );

    case "close":
      return (
        <>
          <path d="m6 6 12 12" />
          <path d="M18 6 6 18" />
        </>
      );

    case "key":
      return (
        <>
          <circle cx="8" cy="15" r="4" />
          <path d="m11 12 8-8" />
          <path d="m16 7 2 2" />
          <path d="m14 9 2 2" />
        </>
      );

    case "schedule":
      return (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v5l3 2" />
        </>
      );

    case "verified_user":
      return (
        <>
          <path d="M12 3 5 6v5c0 5 3.5 8.5 7 10 3.5-1.5 7-5 7-10V6z" />
          <path d="m9.5 12 1.8 1.8 3.5-3.8" />
        </>
      );

    case "eco":
      return (
        <>
          <path d="M5 13c0-5 4-8 11-8 0 6.5-3 11-8 11-1.7 0-3-1.3-3-3Z" />
          <path d="M6 18c2-2.5 5-4.5 9-6" />
        </>
      );

    case "send":
      return (
        <>
          <path d="M21 3 3 11l7 3 3 7 8-18Z" />
          <path d="M10 14 21 3" />
        </>
      );

    case "download":
      return (
        <>
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 20h14" />
        </>
      );

    case "upload":
    case "upload_file":
      return (
        <>
          <path d="M12 15V3" />
          <path d="m7 8 5-5 5 5" />
          <path d="M5 20h14" />
        </>
      );

    case "handshake":
      return (
        <>
          <path d="m11 17 2 2a2 2 0 0 0 2.8 0l2.8-2.8a2 2 0 0 0 0-2.8L14 11" />
          <path d="m13 14 3-3a2 2 0 0 0 0-2.8L13.2 5.4a2 2 0 0 0-2.8 0L7 9" />
          <path d="M7 14 2 9" />
          <path d="m17 9 5 5" />
        </>
      );

    case "card_giftcard":
      return (
        <>
          <rect x="3" y="8" width="18" height="13" rx="2" />
          <path d="M12 8v13" />
          <path d="M19 12H5" />
          <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8S13 3 16.5 3a2.5 2.5 0 0 1 0 5" />
        </>
      );

    case "explore":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <polygon points="16.2 7.8 14.1 14.1 7.8 16.2 9.9 9.9 16.2 7.8" />
        </>
      );

    case "bolt":
      return (
        <>
          <path d="M13 2 4.5 13.5H12l-1 8.5 8.5-11.5H12z" />
        </>
      );

    case "auto_mode":
      return (
        <>
          <path d="M12 3a9 9 0 1 0 9 9" />
          <path d="M12 3v4" />
          <path d="M12 3l3 3-3 3" />
        </>
      );

    case "progress_activity":
      return (
        <>
          <path d="M12 3a9 9 0 1 0 4.5 1.9" />
        </>
      );

    case "fact_check":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="m9 10 1.8 1.8 3.2-3.8" />
          <path d="M14 14h3" />
          <path d="M14 10h3" />
        </>
      );

    case "receipt_long":
      return (
        <>
          <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" />
          <path d="M8 10h8" />
          <path d="M8 14h8" />
          <path d="M8 6h4" />
        </>
      );

    case "apartment":
      return (
        <>
          <path d="M3 21h18" />
          <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16" />
          <path d="M9 9h1" />
          <path d="M14 9h1" />
          <path d="M9 13h1" />
          <path d="M14 13h1" />
          <path d="M9 17h6" />
        </>
      );

    case "check_circle":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12.5 2.4 2.4 4.6-4.8" />
        </>
      );

    case "language":
    case "globe":
    case "translate":
      return (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </>
      );

    case "account_balance":
      return (
        <>
          <path d="M3 10h18" />
          <path d="M5 6l7-3 7 3" />
          <path d="M4 10v8" />
          <path d="M9.33 10v8" />
          <path d="M14.67 10v8" />
          <path d="M20 10v8" />
          <path d="M3 18h18" />
          <path d="M2 21h20" />
        </>
      );

    case "account_balance_wallet":
    case "wallet":
      return (
        <>
          <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          <path d="M3 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3" />
          <circle cx="16.5" cy="12" r="1" />
        </>
      );

    case "analytics":
    case "bar_chart":
      return (
        <>
          <path d="M3 3v18h18" />
          <path d="M7 16v-4" />
          <path d="M12 16V8" />
          <path d="M17 16v-6" />
        </>
      );

    default:
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16h.01" />
          <path d="M12 8v5" />
        </>
      );
  }
}

export function VsIcon({ name, className, style, title }: VsIconProps) {
  return (
    <span className={className} style={style} aria-hidden={title ? undefined : true} role={title ? "img" : undefined}>
      <svg
        viewBox="0 0 24 24"
        width="1em"
        height="1em"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="inline-block align-middle"
      >
        {title ? <title>{title}</title> : null}
        {iconGlyph(name)}
      </svg>
    </span>
  );
}

