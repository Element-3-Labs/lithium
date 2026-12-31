import './style.css'
import { driveColors, twoLines } from '@lithium/core'
import type { CSSProperties } from 'react'
import type { BuiltIn } from '../builtin'
import NightDrive from './NightDrive'

/** Painted, in two lines when it's long. */
function Title({ title }: { title: string }) {
  const lines = twoLines(title)
  return <span className="drive-title" data-two={lines ? '' : undefined}>{lines ? <>{lines[0]} <br />{lines[1]}</> : title}</span>
}

export default {
  Scene: NightDrive, Title, empty: true, hides: true, turned: true, tinted: true, className: 'drive-player',
  style: ({ colors }) => ({ '--drive': driveColors(colors).neon }) as CSSProperties,
} satisfies BuiltIn
