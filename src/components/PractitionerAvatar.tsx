import { useState } from 'react';

interface PractitionerAvatarProps {
  name: string;
  initials: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function PractitionerAvatar({
  name,
  initials,
  avatarUrl,
  size = 'md',
}: PractitionerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const sizeClass =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'lg'
        ? 'h-12 w-12 text-sm'
        : 'h-9 w-9 text-xs';

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-[#E4EAE6] dark:border-[#36504A] shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-[#E8F0E8] dark:bg-[#1D3732] text-[#176B67] dark:text-[#75C5B4] border border-[#A8BDA8]/60 dark:border-[#36504A] flex items-center justify-center font-semibold shrink-0`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}
