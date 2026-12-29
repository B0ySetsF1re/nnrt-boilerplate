/** Everything one Vitest worker has to itself, so test files can run in parallel. */
export const workerEnv = (poolId: number | string) => ({
  TYPEORM_DATABASE: `nnrtbp_test_${poolId}`,
  STORE_DEST: `/static_test/${poolId}/`,
});
