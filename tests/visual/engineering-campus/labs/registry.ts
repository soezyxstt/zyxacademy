import type { CampusLab } from "../contract";
import { ms3104TorsionLab } from "./ms3104-torsion";
import { ms3103HxLab } from "./ms3103-hx";
import { ms2203SprinklerLab } from "./ms2203-sprinkler";
import { eeWr90Lab } from "./ee-wr90";
import { eeStatorLab } from "./ee-stator";
import { mathRevolutionLab } from "./math-revolution";
import { mathCurlDivLab } from "./math-curl-div";
import { mathDoubleIntegralLab } from "./math-double-integral";
import { physCollisionLab } from "./phys-collision";
import { physDopplerLab } from "./phys-doppler";
import { physGaussDipoleLab } from "./phys-gauss-dipole";

export const campusLabs: CampusLab[] = [
  ms3104TorsionLab, ms3103HxLab, ms2203SprinklerLab,
  eeWr90Lab, eeStatorLab,
  mathRevolutionLab, mathCurlDivLab, mathDoubleIntegralLab,
  physCollisionLab, physDopplerLab, physGaussDipoleLab,
];
