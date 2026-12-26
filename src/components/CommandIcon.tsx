import React, { useState } from 'react';
import { Terminal } from 'lucide-react';

interface CommandIconProps {
  className?: string;
}

export const CommandIcon: React.FC<CommandIconProps> = ({ className = 'w-4 h-4' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <Terminal className={`${className} text-[#8EC5FF] shrink-0`} aria-hidden="true" />;
  }

  return (
    <img
      src="/static/cmd.svg"
      alt="Commands"
      className={`${className} object-contain shrink-0`}
      onError={(e) => {
        const img = e.currentTarget;
        if (!img.dataset.triedStatics) {
          img.dataset.triedStatics = '1';
          img.src = '/statics/cmd.svg';
        } else {
          setFailed(true);
        }
      }}
    />
  );
};
