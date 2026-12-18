export interface ProductImageProps {
  /** URL stored with the product, e.g. `/images/dripper.webp`. */
  readonly src: string;
  readonly alt: string;
  /** Intrinsic size used to reserve the space before the image loads (no layout shift). */
  readonly width: number;
  readonly height: number;
  /** How wide the image is drawn, so the browser picks the 480 or 960 px file. */
  readonly sizes: string;
  readonly className?: string;
  /** Images above the fold load right away; the rest wait until they are near the viewport. */
  readonly eager?: boolean;
}

/** Store images follow `/images/<name>.webp`, with `<name>-480` and `<name>-960` in AVIF and WebP. */
const STORE_IMAGE = /^\/images\/([a-z0-9-]+)\.webp$/;

function srcSet(name: string, format: 'avif' | 'webp'): string {
  return `/images/${name}-480.${format} 480w, /images/${name}-960.${format} 960w`;
}

/**
 * Responsive product image. The browser takes the first `<source>` it supports (AVIF, then WebP)
 * and, inside it, the smallest file that fills `sizes` on the current screen. Any other URL is
 * shown as a plain image.
 */
export function ProductImage({
  src,
  alt,
  width,
  height,
  sizes,
  className,
  eager = false,
}: ProductImageProps) {
  const image = (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className={className}
    />
  );

  const match = STORE_IMAGE.exec(src);
  if (!match) return image;
  const name = match[1];

  return (
    <picture>
      <source type="image/avif" srcSet={srcSet(name, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={srcSet(name, 'webp')} sizes={sizes} />
      {image}
    </picture>
  );
}
