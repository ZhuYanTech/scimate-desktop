// The candidate and destination must be on the same volume. Keep a complete
// bundle at the public path even if publication is interrupted.
#include <errno.h>
#include <stdio.h>
#include <string.h>

int main(int argc, char **argv) {
    if (argc == 4 && strcmp(argv[1], "--replace") == 0) {
        if (renamex_np(argv[2], argv[3], RENAME_SWAP) == 0) return 0;
        perror("无法替换桌面应用");
        return 1;
    }
    if (argc != 3) {
        fprintf(stderr, "usage: publish-macos-bundle [--replace] candidate destination\n");
        return 2;
    }
    if (renamex_np(argv[1], argv[2], RENAME_EXCL) == 0) return 0;
    if (errno == EEXIST && renamex_np(argv[1], argv[2], RENAME_SWAP) == 0) return 0;
    perror("无法发布桌面应用");
    return 1;
}
