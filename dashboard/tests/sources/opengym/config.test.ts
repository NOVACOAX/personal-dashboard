import { SOURCE_CONFIGS } from '../../../server/sources/validate'

test("openGym's config takes an optional http(s) web address", () => {
  const s = SOURCE_CONFIGS.opengym.schema
  expect(s.parse({ file: 'state-user.json' })).toEqual({ file: 'state-user.json', disabled: false })
  expect(s.parse({ file: 'state-user.json', webUrl: 'http://opengym.home/' })).toEqual({ file: 'state-user.json', webUrl: 'http://opengym.home', disabled: false })
  expect(() => s.parse({ file: 'state-user.json', webUrl: 'javascript:alert(1)' })).toThrow()
  expect(() => s.parse({ file: 'state-user.json', webUrl: 'ftp://gym' })).toThrow()
})
