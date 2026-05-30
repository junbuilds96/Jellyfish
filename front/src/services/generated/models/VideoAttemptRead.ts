/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
/**
 * 视频尝试任务及工作台选择状态。
 */
export type VideoAttemptRead = {
    /**
     * 任务 ID
     */
    task_id: string;
    /**
     * 任务运行状态
     */
    status: string;
    /**
     * 任务进度
     */
    progress: number;
    /**
     * 任务错误信息
     */
    error?: string;
    /**
     * 任务结果
     */
    result?: (Record<string, any> | null);
    /**
     * 任务创建时间戳
     */
    created_at_ts?: (number | null);
    /**
     * 任务更新时间戳
     */
    updated_at_ts?: (number | null);
    /**
     * 任务开始时间戳
     */
    started_at_ts?: (number | null);
    /**
     * 任务结束时间戳
     */
    finished_at_ts?: (number | null);
    /**
     * 本次尝试生成的视频文件 ID
     */
    file_id?: (string | null);
    /**
     * 尝试选择状态：todo / accepted / rejected
     */
    link_status: string;
    /**
     * 尝试序号，从 1 开始
     */
    attempt_index?: (number | null);
    /**
     * 同批尝试总数
     */
    attempt_count?: (number | null);
    /**
     * 完成后是否自动写回镜头
     */
    auto_apply_selected?: boolean;
};

