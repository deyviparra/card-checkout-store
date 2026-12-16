import { render, screen } from '@testing-library/react';
import { App } from './App';

function mockFetch(implementation: () => Promise<Partial<Response>>) {
  globalThis.fetch = jest.fn(implementation) as unknown as typeof fetch;
}

describe('App', () => {
  it('shows the API as online when the health check succeeds', async () => {
    mockFetch(() => Promise.resolve({ ok: true }));
    render(<App />);

    expect(screen.getByRole('status')).toHaveTextContent('checking');
    expect(await screen.findByText('online')).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/health');
  });

  it('shows the API as offline when the health check fails', async () => {
    mockFetch(() => Promise.resolve({ ok: false }));
    render(<App />);

    expect(await screen.findByText('offline')).toBeInTheDocument();
  });

  it('shows the API as offline when the network fails', async () => {
    mockFetch(() => Promise.reject(new Error('network down')));
    render(<App />);

    expect(await screen.findByText('offline')).toBeInTheDocument();
  });
});
