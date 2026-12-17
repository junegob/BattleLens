import { render } from 'preact';

function App() {
  return (
    <main>
      <h1>ShowdownEnhanced</h1>
      <p>Monotype learning client — Phase 1 workspace scaffold.</p>
    </main>
  );
}

const root = document.getElementById('app');
if (root) {
  render(<App />, root);
}
