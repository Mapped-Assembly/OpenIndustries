import { createRoot } from 'react-dom/client';
import { RustWorkbench } from './components/rust-workbench';
import { NativeRuntimeWorkbench } from './components/native-runtime-workbench';
import './style.css';
import './workspace.css';

// Both views consume the same Rust authority. No legacy workspace is mounted.
const runtime = new URLSearchParams(location.search).get('runtime');
createRoot(document.getElementById('root')!).render(
  runtime === 'wasm' || runtime === 'openforma' ? <NativeRuntimeWorkbench/> : <RustWorkbench/>,
);
