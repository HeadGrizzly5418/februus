import React from 'react'
import { cn } from '../utils'

interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean
  size?: 'sm' | 'md'
}

export const IconButton = React.forwardRef<HTMLButtonElement, Props>(
  ({ className, active, size = 'md', ...props }, ref) => (
    <button
      ref={ref}
      {...props}
      className={cn(
        'no-drag inline-flex items-center justify-center rounded-md transition-colors',
        'text-fg-muted hover:text-fg hover:bg-bg-subtle',
        active && 'bg-bg-subtle text-fg',
        size === 'sm' ? 'h-7 w-7' : 'h-8 w-8',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        className,
      )}
    />
  ),
)
IconButton.displayName = 'IconButton'
