-- CreateTable
CREATE TABLE `meshcore_nodes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `public_key` VARCHAR(64) NOT NULL,
    `name` VARCHAR(191) NULL,
    `node_type` INTEGER NOT NULL,
    `latitude` DECIMAL(10, 7) NULL,
    `longitude` DECIMAL(10, 7) NULL,
    `advert_timestamp` BIGINT NULL,
    `last_advert_at` DATETIME(3) NOT NULL,
    `observer_iata` VARCHAR(16) NULL,
    `observer_public_key` VARCHAR(64) NULL,
    `mqtt_connection_state_updated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `meshcore_nodes_public_key_key`(`public_key`),
    INDEX `meshcore_nodes_last_advert_at_idx`(`last_advert_at`),
    INDEX `meshcore_nodes_updated_at_idx`(`updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

