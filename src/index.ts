import { World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { startGame } from './client/game.ts';
import './client/style.css';

const surface = document.getElementById('scene-container')!;
World.create(surface, projectOptions)
  .then((world) => startGame(world, surface))
  .catch((error: unknown) => {
    console.error(error);
    document.getElementById('status')!.textContent = 'Could not open the flight view. Check WebGL support and reload.';
  });
