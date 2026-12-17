package ec.integrasign.auth.acceso;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface CodigoRepositorio extends JpaRepository<Codigo, UUID> {
  Optional<Codigo> findFirstByCuentaIdAndPropositoOrderByCreadoEnDesc(UUID cuentaId, Codigo.Proposito proposito);

  @Modifying
  @Query("update Codigo c set c.usado = true where c.cuentaId = ?1 and c.proposito = ?2")
  void anularAnteriores(UUID cuentaId, Codigo.Proposito proposito);
}
