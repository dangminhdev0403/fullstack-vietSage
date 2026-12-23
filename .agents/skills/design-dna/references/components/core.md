# Core Components

## Buttons and inputs
Primary actions: 16px text (or 14px inside compact toolbars), 44px minimum touch height, explicit focus/loading/disabled state. Inputs inherit body font and never zoom on mobile.

- **Primary CTA button**: Fresh vibrant emerald (`bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs shadow-emerald-600/20`) matching `SWAL_CONFIRM_BTN_CLASS` in `src/libs/swal.ts`.
- **Soft / Edit secondary button**: Light emerald tint (`border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`) or clean white (`border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`).
- **Close / Cancel button**: Always crisp light surface (`border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`), never dark black (`bg-slate-900`).
- **Destructive button**: Outlined rose (`border border-rose-300 bg-white text-rose-700 hover:bg-rose-50`) or solid `bg-rose-600 hover:bg-rose-500 text-white`.
- **Forbidden on light operational surfaces**: Murky near-black green (`bg-[#24473d]`, `bg-[#1c3831]`, `bg-[#1c5443]`) or stark black (`bg-slate-900`) buttons.

## Cards
Cards use semantic surfaces, consistent internal padding, and one radius tier chosen by prominence. Hover lift is optional, restrained, and pointer-only.

## Navigation
One active destination per level. Labels remain readable and wrap/truncate deliberately for translated text.

## Tables and status
Tables preserve 14px minimum metadata and 16px important values. Status includes text/icon, not color alone.
