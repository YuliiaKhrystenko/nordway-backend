import React from "react";
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    box: "m12 3 9 5-9 5-9-5 9-5z M3 8v9l9 5 9-5V8 M12 13v9 M7.5 5.5l9 5",
    book: "M4 3h14a2 2 0 0 1 2 2v16H6a2 2 0 0 1-2-2V3z M4 17h16 M8 7h8 M8 11h6",
    plus: "M12 5v14 M5 12h14",
    search: "M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
    external: "M14 3h7v7 M21 3l-11 11 M10 3H3v18h18v-7",
    chevron: "m9 5 7 7-7 7",
    upload: "M12 16V3 m-5 5 5-5 5 5 M3 15v6h18v-6",
    check: "m5 12 4 4L19 6",
    close: "m6 6 12 12 M6 18 18 6",
    back: "m14 5-7 7 7 7",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    image: "M3 3h18v18H3z m0 14 6-6 5 5 3-3 4 4 M16 7h.01",
    help: "M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3 M12 18h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
    leaf: "M20 3C8 2 2 8 5 15s15 5 15-12z M4 21 16 9",
    clock: "M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
    settings: "M4 7h16 M4 17h16 M8 4v6 M16 14v6",
    trash: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] || paths.grid} />
    </svg>
  );
}
export function StudioIcon() {
  return <Icon name="leaf" />;
}
