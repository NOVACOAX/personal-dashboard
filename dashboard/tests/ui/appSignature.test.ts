import { appSignatureText } from '../../app/utils/settingsSources'

const exp = { expiresAt: '2026-11-30T11:45:00.000Z', daysLeft: 5, warn: false }

it('says when the iPhone app was signed until, and warns from 2 days before', () => {
  expect(appSignatureText(exp)).toEqual({ line: 'app signed until Mon 30 Nov', badge: null })
  expect(appSignatureText({ ...exp, daysLeft: 2, warn: true })).toEqual({ line: 'app signed until Mon 30 Nov', badge: 'Re-sign in 2 days' })
  expect(appSignatureText({ ...exp, daysLeft: 1, warn: true }).badge).toBe('Re-sign by tomorrow')
  expect(appSignatureText({ ...exp, daysLeft: 0, warn: true }).badge).toBe('Re-sign today')
})

it('an app with no expiry (Android) has nothing to say', () => {
  expect(appSignatureText(null)).toEqual({ line: null, badge: null })
})
