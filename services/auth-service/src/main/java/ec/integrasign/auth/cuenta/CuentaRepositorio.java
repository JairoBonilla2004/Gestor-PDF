package ec.integrasign.auth.cuenta;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface CuentaRepositorio extends JpaRepository<Cuenta, UUID> {
  boolean existsByCorreo(String correo);
  boolean existsByCedula(String cedula);
  Optional<Cuenta> findByCorreo(String correo);
  List<Cuenta> findByRolOrderByCreadaEnDesc(Cuenta.Rol rol);
  long countByRolAndEstado(Cuenta.Rol rol, Cuenta.Estado estado);

  /** Bloquea la fila: dos intentos simultáneos no pueden saltarse el contador. */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select c from Cuenta c where c.correo = ?1")
  Optional<Cuenta> bloquearPorCorreo(String correo);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select c from Cuenta c where c.id = ?1")
  Optional<Cuenta> bloquearPorId(UUID id);
}
