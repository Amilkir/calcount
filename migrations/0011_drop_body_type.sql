-- El tipo de cuerpo y su ajuste ya no se usan en ningún cálculo.
ALTER TABLE "Profile" DROP COLUMN "bodyType";
ALTER TABLE "Profile" DROP COLUMN "useBodyTypeAdjustment";
