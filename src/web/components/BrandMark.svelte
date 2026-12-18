<script lang="ts">
  /** The Cartoline logo. Same drawing as public/brand/logo.svg (tests keep them equal). */
  let { size = 40, label }: { size?: number; label?: string } = $props();
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 64 64"
  width={size}
  height={size}
  style="flex: none"
  focusable="false"
  role={label ? "img" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : "true"}
>
  <g transform="rotate(-7 32 32)">
    <rect x="6" y="14" width="52" height="36" rx="3" fill="#fff" stroke="#1F3642" stroke-width="3"/>
    <path d="M34 21v22" stroke="#1F3642" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M39 36h13 M39 42h10" stroke="#1F3642" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="43" y="19" width="10" height="11" rx="1" fill="#B5452F"/>
    <path d="M12 27q3.5-3.5 7 0t7 0 M12 35q3.5-3.5 7 0t7 0" fill="none" stroke="#3C5A99" stroke-width="2.6" stroke-linecap="round"/>
  </g>
</svg>
