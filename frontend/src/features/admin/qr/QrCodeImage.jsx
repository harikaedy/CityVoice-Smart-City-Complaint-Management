import { QRCodeSVG } from 'qrcode.react'

/**
 * The QR itself (own lazy chunk). Phone scanners need dark modules on a light
 * tile, so this tile is white with black modules in both themes on purpose.
 */
export default function QrCodeImage({ value, title }) {
  return (
    <div className="mx-auto w-fit rounded-xl bg-white p-3 text-black shadow-card">
      <QRCodeSVG value={value} size={224} level="M" marginSize={1} bgColor="transparent" fgColor="currentColor" title={title} />
    </div>
  )
}
