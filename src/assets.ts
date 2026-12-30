import { defineAssets } from '@iwsdk/core';
import { cockpitShell } from './scene-assets/cockpit.scene-asset.ts';
import { controlPanel } from './scene-assets/control-panel.scene-asset.ts';
import { island } from './scene-assets/island.scene-asset.ts';
import { outerIsland } from './scene-assets/outer-island.scene-asset.ts';
import { hollowCoast } from './scene-assets/hollow-coast.scene-asset.ts';
import { armoredTarget, bunkerTarget } from './scene-assets/outer-targets.scene-asset.ts';
import { rangeTarget } from './scene-assets/range-target.scene-asset.ts';
import { crewTurret } from './scene-assets/crew-turret.scene-asset.ts';
import { fortress, convoyTruck, portGun } from './scene-assets/fortress.scene-asset.ts';
import { bomber, defenseDrone } from './scene-assets/bomber.scene-asset.ts';
import { helicopter } from './scene-assets/helicopter.scene-asset.ts';
import { bluePlane, orangePlane, swiftPlane, bulwarkPlane } from './scene-assets/aircraft.scene-asset.ts';
import { ballTurretInterior, bellyTurret, poweredNose, poweredNoseInterior, poweredYoke } from './scene-assets/powered-nose.scene-asset.ts';
import { gunnerStations } from './scene-assets/gunner-stations.scene-asset.ts';
import { crewFigure } from './scene-assets/crew-figure.scene-asset.ts';
import { dashScope } from './scene-assets/dash-scope.scene-asset.ts';
import { gunshipEye } from './scene-assets/gunship-eye.scene-asset.ts';
import { laserScope } from './scene-assets/laser-scope.scene-asset.ts';
import { seekerEye } from './scene-assets/seeker-eye.scene-asset.ts';
import { windowGun } from './scene-assets/window-gun.scene-asset.ts';
import { bombCockpit } from './scene-assets/bomb-cockpit.scene-asset.ts';
import { bombStation } from './scene-assets/bomb-station.scene-asset.ts';
import { armoredTruck, enemyTruck, gunTruck, hardenedBunker, heavyFlak, mobileFlak } from './scene-assets/veteran-targets.scene-asset.ts';
import { enemyBomber } from './scene-assets/enemy-bomber.scene-asset.ts';
import { parkedAircraft } from './scene-assets/parked-aircraft.scene-asset.ts';

export default defineAssets({
  island, outerIsland, hollowCoast, bluePlane, orangePlane, swiftPlane, helicopter, cockpitShell, rangeTarget, crewTurret,
  fortress, convoyTruck, portGun, bomber, defenseDrone, gunnerStations, controlPanel,
  bulwarkPlane, poweredNose, poweredNoseInterior, poweredYoke, ballTurretInterior, bellyTurret, armoredTarget, bunkerTarget,
  crewFigure, laserScope, dashScope, gunshipEye, windowGun, seekerEye, bombStation, bombCockpit, parkedAircraft, enemyBomber,
  heavyFlak, mobileFlak, armoredTruck, hardenedBunker, enemyTruck, gunTruck,
});
