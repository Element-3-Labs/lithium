import { shot } from './shots'

/** Whether a section can be shown with a picture: a diagram, or a screenshot that exists. */
export const hasVisual = (s: { shot?: string; diagram?: string }) => Boolean(s.diagram || (s.shot && shot(s.shot)))
