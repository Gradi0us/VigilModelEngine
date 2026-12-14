interface VigilLogoProps {
  size?: number;
  className?: string;
}

/** Vigil mark: an eye-like aperture built from two chevrons around a signal dot. */
export function VigilLogo({ size = 22, className }: VigilLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-label="Vigil"
      role="img"
    >
      <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" fill="#121518" stroke="rgba(236,238,238,0.16)" />
      <path d="M5 7.5 L12 17 L19 7.5" stroke="#ECEEEE" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="9" r="1.9" fill="#3DC2AE" />
    </svg>
  );
}
