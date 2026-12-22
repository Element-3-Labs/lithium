import { useEffect, useState } from 'react'

/** Seconds left of a countdown that runs while `counting`, and calls `onDone` once at zero. */
export function useCountdown(seconds: number, counting: boolean, onDone: () => void): number {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    if (!counting) return
    if (left <= 0) return onDone()
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [counting, left])
  return left
}
