#!/bin/bash

# 颜色输出
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}  VSCode Image Viewer - 测试安装脚本${NC}"
echo -e "${YELLOW}========================================${NC}"

# 扩展信息
EXTENSION_ID="local.vscode-image-viewer"
VSIX_FILE="vscode-image-viewer-0.0.1.vsix"

# 1. 卸载已安装的扩展
echo -e "\n${YELLOW}[1/3] 检查并卸载旧版本...${NC}"
if code --list-extensions | grep -q "$EXTENSION_ID"; then
    echo -e "${RED}发现已安装的扩展，正在卸载...${NC}"
    code --uninstall-extension "$EXTENSION_ID"
    if [ $? -eq 0 ]; then
        echo -e "${GREEN}✓ 卸载成功${NC}"
    else
        echo -e "${RED}✗ 卸载失败${NC}"
        exit 1
    fi
else
    echo -e "${GREEN}✓ 未发现旧版本${NC}"
fi

# 2. 编译并打包
echo -e "\n${YELLOW}[2/3] 编译并打包扩展...${NC}"
npm run compile
if [ $? -ne 0 ]; then
    echo -e "${RED}✗ 编译失败${NC}"
    exit 1
fi

npx vsce package
if [ $? -ne 0 ]; then
    echo -e "${RED}✗ 打包失败${NC}"
    exit 1
fi

# 检查生成的 .vsix 文件
if [ ! -f "$VSIX_FILE" ]; then
    # 尝试查找生成的 .vsix 文件
    VSIX_FILE=$(ls -t *.vsix 2>/dev/null | head -n 1)
    if [ -z "$VSIX_FILE" ]; then
        echo -e "${RED}✗ 未找到 .vsix 文件${NC}"
        exit 1
    fi
fi
echo -e "${GREEN}✓ 打包成功: $VSIX_FILE${NC}"

# 3. 安装新版本
echo -e "\n${YELLOW}[3/3] 安装新版本...${NC}"
code --install-extension "$VSIX_FILE" --force
if [ $? -eq 0 ]; then
    echo -e "${GREEN}✓ 安装成功${NC}"
else
    echo -e "${RED}✗ 安装失败${NC}"
    exit 1
fi

echo -e "\n${GREEN}========================================${NC}"
echo -e "${GREEN}  完成！扩展已成功更新${NC}"
echo -e "${GREEN}========================================${NC}"
echo -e "${YELLOW}提示: 请重新加载 VSCode 窗口以激活扩展${NC}"
echo -e "  按 ${YELLOW}Cmd+Shift+P${NC} (Mac) 或 ${YELLOW}Ctrl+Shift+P${NC} (Windows/Linux)"
echo -e "  输入 ${YELLOW}Reload Window${NC} 并回车"
