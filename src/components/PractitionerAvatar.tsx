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
        className={`${sizeClass} rounded-full object-cover border border-line dark:border-line shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-success-bg dark:bg-success-bg text-accent-text dark:text-accent-text border border-line-strong/60 dark:border-line flex items-center justify-center font-semibold shrink-0`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}
