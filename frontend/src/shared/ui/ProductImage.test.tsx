import { render, screen } from '@testing-library/react';
import { ProductImage } from './ProductImage';

describe('ProductImage', () => {
  it('offers AVIF and WebP in two widths for store images', () => {
    const { container } = render(
      <ProductImage src="/images/mug.webp" alt="Stoneware mug" width={400} height={300} sizes="50vw" />,
    );

    const sources = container.querySelectorAll('source');
    expect(sources).toHaveLength(2);
    expect(sources[0]).toHaveAttribute('type', 'image/avif');
    expect(sources[0]).toHaveAttribute('srcset', '/images/mug-480.avif 480w, /images/mug-960.avif 960w');
    expect(sources[1]).toHaveAttribute('srcset', '/images/mug-480.webp 480w, /images/mug-960.webp 960w');
    expect(sources[1]).toHaveAttribute('sizes', '50vw');

    const image = screen.getByRole('img', { name: 'Stoneware mug' });
    expect(image).toHaveAttribute('src', '/images/mug.webp');
    expect(image).toHaveAttribute('width', '400');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('shows any other URL as a plain image, loaded eagerly when asked', () => {
    const { container } = render(
      <ProductImage src="https://cdn.example.com/a.png" alt="Other" width={10} height={10} sizes="10px" eager />,
    );

    expect(container.querySelector('picture')).toBeNull();
    expect(screen.getByRole('img', { name: 'Other' })).toHaveAttribute('loading', 'eager');
  });
});
