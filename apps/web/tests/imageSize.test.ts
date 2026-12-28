import { describe, expect, it } from 'vitest'
import { imageWidth, sizedSrc } from '@/lib/image'

describe('imageWidth', () => {
  it('rounds the drawn size × density up to a server width', () => {
    expect(imageWidth(48, 1)).toBe(48)
    expect(imageWidth(48, 2)).toBe(96)
    expect(imageWidth(160, 1.5)).toBe(240)
  })
  it('caps the density at 2', () => {
    expect(imageWidth(160, 3)).toBe(320)
  })
  it('never asks past the largest width', () => {
    expect(imageWidth(1600, 2)).toBe(1920)
  })
})

describe('sizedSrc', () => {
  it('sets width on a server image, replacing one already there', () => {
    expect(sizedSrc('/api/v1/items/1/images/poster?v=3', 48, 2)).toBe('/api/v1/items/1/images/poster?v=3&width=96')
    expect(sizedSrc('/api/v1/items/1/images/poster?v=3&width=640', 48, 1)).toBe('/api/v1/items/1/images/poster?v=3&width=48')
  })
  it('leaves the ThumbHash out', () => {
    expect(sizedSrc('/api/v1/items/1/images/poster?v=3&h=3OcRJYB4', 48, 2)).toBe('/api/v1/items/1/images/poster?v=3&width=96')
  })
  it('adds a query to a URL without one', () => {
    expect(sizedSrc('/api/v1/people/4/photo', 96, 1)).toBe('/api/v1/people/4/photo?width=96')
    expect(sizedSrc('https://srv.example/api/v1/users/1/avatar?v=2', 20, 2)).toBe('https://srv.example/api/v1/users/1/avatar?v=2&width=48')
  })
  it('picks the smallest TMDB rendition that covers it', () => {
    expect(sizedSrc('https://image.tmdb.org/t/p/original/a.jpg', 56, 2)).toBe('https://image.tmdb.org/t/p/w154/a.jpg')
    expect(sizedSrc('https://image.tmdb.org/t/p/w342/a.jpg', 160, 1)).toBe('https://image.tmdb.org/t/p/w185/a.jpg')
    expect(sizedSrc('https://image.tmdb.org/t/p/original/b.jpg', 1600, 2)).toBe('https://image.tmdb.org/t/p/w1280/b.jpg')
  })
  it('picks TVmaze and Cover Art Archive renditions', () => {
    const maze = 'https://static.tvmaze.com/uploads/images/original_untouched/643/1.jpg'
    expect(sizedSrc(maze, 160, 2)).toBe('https://static.tvmaze.com/uploads/images/medium_portrait/643/1.jpg')
    expect(sizedSrc(maze, 640, 1)).toBe(maze)
    expect(sizedSrc('https://coverartarchive.org/release/x/front-250', 48, 2)).toBe('https://coverartarchive.org/release/x/front-250')
    expect(sizedSrc('https://coverartarchive.org/release/x/front-250', 288, 2)).toBe('https://coverartarchive.org/release/x/front-1200')
  })
  it('leaves other URLs and empty ones alone', () => {
    expect(sizedSrc('https://coverartarchive.org/release/x/front-500.jpg', 48, 2)).toBe('https://coverartarchive.org/release/x/front-500.jpg')
    expect(sizedSrc(null, 48)).toBeNull()
  })
})
