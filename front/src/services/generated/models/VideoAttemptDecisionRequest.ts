/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
/**
 * 视频尝试采用/拒绝请求。
 */
export type VideoAttemptDecisionRequest = {
    /**
     * 决策状态
     */
    status: 'accepted' | 'rejected';
    /**
     * 拒绝原因（MVP 仅尽量记录）
     */
    reject_reason?: (string | null);
};

