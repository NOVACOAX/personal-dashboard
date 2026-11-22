import { disconnectSource } from '../../sources/disconnect'

/** DELETE /api/sources/<immich|kavita|spotify|google>: Disconnect. Sources with their own folder or file have their own route. */
export default defineEventHandler(event => disconnectSource(getRouterParam(event, 'provider') ?? ''))
