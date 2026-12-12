import { useId } from 'react';
import { Check } from 'lucide-react';

export function ConnectedChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="m3-connected-buttons" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={id}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span>
            {value === option.value && <Check size={18} aria-hidden />}
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}
