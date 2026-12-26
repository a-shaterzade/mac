import React from 'react';

interface ScrewdriverIconProps {
  className?: string;
}

export const ScrewdriverIcon: React.FC<ScrewdriverIconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M9.5 11.7L12.3 14.5L6.6 20.2A1.98 1.98 0 0 1 3.8 17.4Z" />
    <path d="M10.9 13.1L17.2 6.8" />
    <path d="M16.5 6.1L19.3 3.3L20.7 4.7L17.9 7.5Z" />
    <path d="M6.2 17.8L9.1 14.9" />
  </svg>
);
