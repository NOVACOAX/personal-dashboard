/** The phone app checks its device token with this: which token it is. Device tokens only. */
export default defineEventHandler((event) => {
  const device = event.context.device as { id: number; name: string } | undefined
  if (!device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  return { device: { id: device.id, name: device.name } }
})
