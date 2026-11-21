import { z } from 'zod'
import type { Db } from '../db/client'
import type { AdbErrorKind } from '../lib/adb'
import { getSetting, setSetting } from './store'

/** The TV ("Living Room TV") answers ADB here; the user fixed its address on 2026-11-20. */
export const TV_DEFAULT_ADDRESS = '192.168.1.20:5555'
export const TV_NAME = "Living Room TV"

/** Written by the `tv-apps` job each run. */
export type TvStatus = { state: 'ok' | AdbErrorKind; at: string }

export async function getTvSettings(db: Db): Promise<{ address: string; status: TvStatus | null }> {
  const address = await getSetting<string>(db, 'tv.address')
  return { address: typeof address === 'string' && address ? address : TV_DEFAULT_ADDRESS, status: await getSetting<TvStatus>(db, 'tv.status') }
}

export const saveTvAddress = (db: Db, address: string) => setSetting(db, 'tv.address', address)

const HOST = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/

/** host:port only (it becomes an adb argument). */
export const TvAddressBody = z.object({ address: z.string().trim() }).refine(({ address }) => {
  const m = /^(.+):(\d{1,5})$/.exec(address)
  return Boolean(m && HOST.test(m[1]) && Number(m[2]) >= 1 && Number(m[2]) <= 65535)
}, { message: 'Use host:port, e.g. 192.168.1.20:5555', path: ['address'] })
