import { expect, it } from 'vitest'
import { splitThumbhash } from '../src/thumbhash'

it('takes the hash out of a picture’s URL, as plain base64', () => {
  expect(splitThumbhash('/api/v1/items/1/images/poster?v=3-x&h=3OcRJYB4d3h_iIeHeEh3eIhw-j2w')).toEqual({ url: '/api/v1/items/1/images/poster?v=3-x', hash: '3OcRJYB4d3h/iIeHeEh3eIhw+j2w' })
  expect(splitThumbhash('https://srv.example/api/v1/items/1/images/poster?v=3&h=abcde&width=96')).toEqual({ url: 'https://srv.example/api/v1/items/1/images/poster?v=3&width=96', hash: 'abcde===' })
  expect(splitThumbhash('/api/v1/items/1/images/poster?h=abcd&width=96')).toEqual({ url: '/api/v1/items/1/images/poster?width=96', hash: 'abcd' })
})

it('leaves a URL without one, and other addresses, alone', () => {
  for (const url of ['/api/v1/items/1/images/poster?v=3', 'https://img.example/a.jpg?v=1&h=300', null, undefined]) expect(splitThumbhash(url)).toEqual({ url, hash: null })
})
