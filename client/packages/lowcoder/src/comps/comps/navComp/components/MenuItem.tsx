import { ActiveTextColor, GreyTextColor } from "constants/style";
import { EditPopover, SimplePopover } from "lowcoder-design";
import { PointIcon } from "lowcoder-design";
import React, { useState } from "react";

/**
 * ⚠️ P7.31 — une configuration d'item invalide (ex. action `openAppPage`
 * héritée) faisait planter TOUT le root React (page blanche). Ce garde-fou
 * isole l'erreur dans le popover de l'item.
 */
class MenuItemErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div style={{ padding: 8, color: "#b3261e", fontSize: 12 }}>
          Configuration de l&apos;item invalide (action non prise en charge).
          <br />
          Supprimez l&apos;action « Open app page » de cet item.
        </div>
      );
    }
    return this.props.children;
  }
}
import styled from "styled-components";
import { NavCompType } from "comps/comps/navComp/components/types";
import { trans } from "i18n";

export interface IMenuItemProps {
  item: NavCompType;
  onDelete?: () => void;
  onAddSubMenu?: () => void;
}

const MenuItemWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const MenuItemContent = styled.div`
  width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
  flex: 1;
  color: #333;
  font-size: 13px;
`;

const StyledPointIcon = styled(PointIcon)`
  color: ${GreyTextColor};

  &:hover {
    color: ${ActiveTextColor};
  }
`;

const MenuItem: React.FC<IMenuItemProps> = (props) => {
  const {
    item,
    onDelete,
    onAddSubMenu,
  } = props;

  const [isConfigPopShow, showConfigPop] = useState(false);

  const handleDel = () => {
    onDelete?.();
  };

  const handleAddSubMenu = () => {
    onAddSubMenu?.();
  };

  const content = (
    <MenuItemErrorBoundary>
      <MenuItemWrapper>{item.getPropertyView()}</MenuItemWrapper>
    </MenuItemErrorBoundary>
  );

  return (
    <>
      <SimplePopover
        title={trans("edit")}
        content={content}
        visible={isConfigPopShow}
        setVisible={showConfigPop}
      >
        <MenuItemContent 
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {item.children.label.getView() || trans("untitled")}
        </MenuItemContent>
      </SimplePopover>
      <EditPopover
        del={handleDel}
        add={onAddSubMenu ? handleAddSubMenu : undefined}
        addText={trans("navigation.addText")}
      >
        <StyledPointIcon />
      </EditPopover>
    </>
  );
};

export default MenuItem;
