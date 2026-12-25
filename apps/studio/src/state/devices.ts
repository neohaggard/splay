export type DeviceId = "iphone" | "iphone-max" | "iphone-se" | "pixel" | "ipad"
export interface Device { id: DeviceId; name: string; width: number; height: number; radius: number }

export const DEVICES: Device[] = [
  { id: "iphone", name: "iPhone 17", width: 402, height: 874, radius: 48 },
  { id: "iphone-max", name: "iPhone 17 Pro Max", width: 440, height: 956, radius: 50 },
  { id: "iphone-se", name: "iPhone SE", width: 375, height: 667, radius: 12 },
  { id: "pixel", name: "Pixel 10", width: 412, height: 923, radius: 34 },
  { id: "ipad", name: "iPad mini", width: 744, height: 1133, radius: 26 },
]
export const deviceOf = (id: DeviceId) => DEVICES.find(d => d.id === id) ?? DEVICES[0]!
