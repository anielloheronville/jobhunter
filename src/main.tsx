import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, SemMotor } from './App.tsx';
import { rotaDoEndereco } from './nucleo/rotas.ts';
import './index.css';

const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('A página não tem o elemento "raiz".');

// Os testes automatizados acompanham estes atributos desde o primeiro instante;
// depois disso quem os mantém em dia é o App.
raiz.dataset.rota = rotaDoEndereco();
raiz.dataset.pronto = 'false';

// Sem a ponte criada pelo preload não há de onde tirar dados: melhor explicar do que mostrar uma tela em branco.
const temMotor = typeof (window as Partial<Window>).jobhunter === 'object';

createRoot(raiz).render(<StrictMode>{temMotor ? <App /> : <SemMotor />}</StrictMode>);
