-- CreateTable
CREATE TABLE `meshcore_links` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `from_public_key` VARCHAR(64) NOT NULL,
    `to_public_key` VARCHAR(64) NOT NULL,
    `packet_count` INTEGER NOT NULL DEFAULT 1,
    `last_snr` DOUBLE NULL,
    `last_rssi` INTEGER NULL,
    `last_heard_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `meshcore_links_to_public_key_idx`(`to_public_key`),
    INDEX `meshcore_links_last_heard_at_idx`(`last_heard_at`),
    UNIQUE INDEX `meshcore_links_from_public_key_to_public_key_key`(`from_public_key`, `to_public_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `meshcore_link_observers` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `from_public_key` VARCHAR(64) NOT NULL,
    `to_public_key` VARCHAR(64) NOT NULL,
    `observer_public_key` VARCHAR(64) NOT NULL,
    `last_heard_at` DATETIME(3) NOT NULL,

    INDEX `meshcore_link_observers_last_heard_at_idx`(`last_heard_at`),
    UNIQUE INDEX `meshcore_link_observers_from_public_key_to_public_key_observ_key`(`from_public_key`, `to_public_key`, `observer_public_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
