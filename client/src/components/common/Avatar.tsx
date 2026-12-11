import { getInitials } from '../../utils/format';

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  speaking?: boolean;
  isGroup?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const GRADIENTS = [
  'from-violet-600 to-indigo-600',
  'from-fuchsia-600 to-purple-600',
  'from-blue-600 to-cyan-500',
  'from-emerald-600 to-teal-500',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
];

function pickGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
}

export function Avatar({
  name,
  src,
  size = 'md',
  online,
  speaking = false,
  isGroup = false,
}: AvatarProps) {
  const sizeClass = SIZE_CLASSES[size];
  const gradient = pickGradient(name || 'PROCHAT');

  return (
    <div className="relative inline-flex shrink-0">
      <div
        className={`${sizeClass} ${
          isGroup ? 'rounded-2xl' : 'rounded-full'
        } overflow-hidden flex items-center justify-center font-bold text-white shadow-md select-none bg-gradient-to-br ${gradient} ${
          speaking ? 'ring-2 ring-emerald-400 speaking-ring' : ''
        }`}
      >
        {src ? (
          <img
            src={src}
            alt={name}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <span>{getInitials(name)}</span>
        )}
      </div>
      {online !== undefined && online && (
        <span
          title="Tarmoqda"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-[var(--bg-surface)]"
        />
      )}
    </div>
  );
}
